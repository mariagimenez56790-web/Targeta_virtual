import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Cara } from './js/cara.js';
import { Efectos } from './js/efectos.js';
import { construirSecuencia } from './js/secuencia.mjs';
import { AudioExperiencia, labiosEn, tramoEn } from './js/audio.js';

const elemento = id => document.getElementById(id);
const parametros = new URLSearchParams(location.search);
// Tarjeta incluida en este paquete.
const TARJETAS = {"B": "tarjeta.mind"};
const depurar = parametros.get('debug') === '1';
const camara = elemento('camara');
const acciones = new Map();
const morphs = new Map();
const categorias = ['bailar', 'expresiones', 'hablar', 'sorpresa', 'celebrar', 'sonido'];
const fundido = 0.35;
let config, curvas, guion, expresiones, ar, mezclador, cara, efectos, audio;
let accion, transicion, terminado, eventosManuales = [], limiteManual = Infinity;
let estado = 'en espera', entrada = 0, ultimoError = '', detectadoAntes = false;
let secuencia, solicitud = 0, indiceFrase = 0, guinoIzquierdo = true;
let subtituloActual = '', tiempoVisual = 0;
const colaSubtitulo = 1.5;
const fundidoSubtitulo = 0.35;

async function pedir(ruta) {
  const respuesta = await fetch(new URL(ruta, import.meta.url));
  if (!respuesta.ok) throw new Error(ruta + ' · HTTP ' + respuesta.status);
  return respuesta;
}

function informar(mensaje, error) {
  ultimoError = String(error ?? mensaje);
  if (depurar) elemento('debug').textContent = estado + '\n' + ultimoError;
  const aviso = elemento('bienvenida').hidden ? elemento('aviso') : elemento('mensaje');
  aviso.textContent = mensaje;
  aviso.hidden = false;
}

function ajustarSonido() {
  audio?.volumen(Number(elemento('volumen').value));
  audio?.musicaActiva(elemento('musica').checked);
}

function elegirClip(nombre, reiniciar = false) {
  const siguiente = acciones.get(nombre);
  if (siguiente === accion && !reiniciar) return;
  const pesos = new Map([...acciones.values()].filter(item => item.isScheduled())
    .map(item => [item, item.getEffectiveWeight()]));
  if (!siguiente.isScheduled() || reiniciar) siguiente.reset().play();
  accion = siguiente;
  terminado = false;
  transicion = pesos.size ? { inicio: mezclador.time, pesos } : null;
  siguiente.setEffectiveWeight(transicion ? pesos.get(siguiente) ?? 0 : 1);
}

function actualizarMezcla(dt) {
  if (!transicion) return;
  const avance = Math.min(1, (mezclador.time + dt - transicion.inicio) / fundido);
  for (const item of acciones.values()) {
    if (!item.isScheduled()) continue;
    item.setEffectiveWeight(THREE.MathUtils.lerp(transicion.pesos.get(item) ?? 0, Number(item === accion), avance));
    if (avance === 1 && item !== accion) item.stop();
  }
  if (avance === 1) transicion = null;
}

function limpiarExperiencia() {
  solicitud++;
  audio.detener();
  secuencia = null;
  eventosManuales = [];
  limiteManual = Infinity;
  efectos.limpiar();
  cara.elegir(null);
  actualizarSubtitulo(null, 0);
  elemento('aviso').hidden = true;
}

function paginasSubtitulo(texto) {
  const paginas = [''];
  for (const palabra of texto.split(/\s+/)) {
    const i = paginas.length - 1;
    if (paginas[i].length + palabra.length > 46) paginas.push(palabra);
    else paginas[i] += (paginas[i] ? ' ' : '') + palabra;
  }
  return paginas;
}

function actualizarSubtitulo(tramo, t, ultima = false) {
  const subtitulo = elemento('subtitulos');
  if (tramo) {
    const inicio = t - tramo.desde;
    const paginas = tramo.paginas;
    const lapso = tramo.duracion / paginas.length;
    const indice = Math.min(paginas.length - 1, Math.floor(inicio / lapso));
    const avance = inicio - indice * lapso;
    const texto = paginas[indice];
    const salida = ultima && indice === paginas.length - 1 ?
      (tramo.hasta + colaSubtitulo - t) / fundidoSubtitulo : (lapso - avance) / 0.16;
    subtitulo.style.opacity = Math.max(0, Math.min(1, avance / 0.13, salida));
    if (texto !== subtituloActual) subtitulo.textContent = subtituloActual = texto;
  } else if (subtituloActual) {
    subtitulo.textContent = subtituloActual = '';
  }
  subtitulo.hidden = !tramo;
}

async function reproducir(modo, aparecer = false) {
  limpiarExperiencia();
  const peticion = solicitud;
  if (aparecer) entrada = 0;
  elegirClip('Idle');
  try {
    const [voz, musica] = await Promise.all([
      audio.voz(elemento('voz').value),
      modo === 'recuerdo' ? audio.buffer('musica_suave.mp3') : null,
    ]);
    if (peticion !== solicitud) return;
    const [buffer, datos] = voz;
    const plan = construirSecuencia(guion, datos, curvas, modo, indiceFrase);
    if (modo === 'frase') indiceFrase++;
    for (const tramo of plan.pistas) tramo.paginas = paginasSubtitulo(tramo.texto);
    const inicio = audio.tiempo + Math.max(0.07, aparecer ? (1 - entrada) * 0.4 : 0);
    audio.programar(plan, inicio, buffer, musica);
    secuencia = { plan, inicio, visemas: datos.visemas, evento: 0 };
  } catch (error) {
    if (peticion === solicitud) {
      limpiarExperiencia();
      informar('No se pudo reproducir el mensaje. Vuelva a intentarlo.', error);
    }
  }
}

function gestoManual(nombre, duracion = Infinity, expresion = null) {
  limpiarExperiencia();
  elegirClip(nombre, !curvas[nombre].bucle);
  cara.elegir(expresion, duracion);
  limiteManual = tiempoVisual + duracion;
  eventosManuales = Object.entries(curvas[nombre].eventos).sort((a, b) => a[1] - b[1]);
}


function avanzar(dt, t) {
  cara.restaurarCabeza();
  actualizarMezcla(dt);
  mezclador.update(dt);
  tiempoVisual += dt;
  const hablando = Boolean(tramoEn(secuencia?.plan, t));
  cara.actualizar(dt, acciones, labiosEn(secuencia?.plan, t, secuencia?.visemas), hablando);
  efectos.actualizar(dt);
  while (eventosManuales.length && eventosManuales[0][1] <= accion.time) {
    efectos.lanzar(eventosManuales.shift()[0]);
  }
  if (terminado || tiempoVisual >= limiteManual) {
    eventosManuales = [];
    limiteManual = Infinity;
    if (!secuencia) cara.elegir(null);
    elegirClip(hablando ? 'Conversacion' : 'Idle');
  }
}

function actualizarLinea(reloj, anterior) {
  if (!secuencia) {
    avanzar(reloj - anterior, 0);
    return;
  }
  const { plan, inicio } = secuencia;
  const t = reloj - inicio;
  let cursor = anterior;
  while (secuencia.evento < plan.eventos.length && plan.eventos[secuencia.evento].t <= t) {
    const evento = plan.eventos[secuencia.evento++];
    const instante = Math.max(cursor, inicio + evento.t);
    avanzar(instante - cursor, evento.t);
    cursor = instante;
    if (evento.gesto) {
      elegirClip(evento.gesto, !curvas[evento.gesto].bucle);
      cara.elegir(evento.cara, Infinity, true);
    }
    if (evento.efecto) efectos.lanzar(evento.efecto);
  }
  avanzar(reloj - cursor, t);
  const ultimo = plan.pistas.at(-1);
  const finSubtitulo = plan.finVoz + colaSubtitulo;
  const tramo = t >= plan.finVoz && t < finSubtitulo ? ultimo : tramoEn(plan, t);
  actualizarSubtitulo(tramo, t, tramo === ultimo);
  if (t >= Math.max(plan.duracion, finSubtitulo)) secuencia = null;
}

function prepararModelo(gltf) {
  const modelo = gltf.scene;
  const huesos = {};
  modelo.traverse(objeto => {
    if (objeto.isBone) huesos[objeto.name.replace(':', '')] = objeto;
    if (objeto.isSkinnedMesh) objeto.frustumCulled = false;
    for (const [nombre, indice] of Object.entries(objeto.morphTargetDictionary ?? {})) {
      if (!morphs.has(nombre)) morphs.set(nombre, []);
      morphs.get(nombre).push([objeto.morphTargetInfluences, indice]);
    }
  });
  mezclador = new THREE.AnimationMixer(modelo);
  for (const clip of gltf.animations) {
    const pistas = clip.tracks.filter(pista => !/\.morphTargetInfluences(?:\[|$)/.test(pista.name));
    const datos = curvas[clip.name];
    if (!datos) throw new Error('Faltan las curvas de ' + clip.name);
    datos.duracion = clip.duration;
    const item = mezclador.clipAction(new THREE.AnimationClip(clip.name, clip.duration, pistas));
    item.setLoop(datos.bucle ? THREE.LoopRepeat : THREE.LoopOnce, datos.bucle ? Infinity : 1);
    item.clampWhenFinished = !datos.bucle;
    acciones.set(clip.name, item);
  }
  mezclador.addEventListener('finished', evento => { if (evento.action === accion) terminado = true; });
  for (const nombre of ['Head', 'LeftHand', 'RightHand']) {
    if (!huesos['mixamorig' + nombre]) throw new Error('Falta el hueso ' + nombre);
  }
  cara = new Cara(morphs, curvas, expresiones, huesos.mixamorigHead);
  modelo.updateMatrixWorld(true); // sin esto la caja usa matrices sin actualizar y sale a la mitad (revisión de Claude)
  const caja = new THREE.Box3().setFromObject(modelo, true);
  const centro = caja.getCenter(new THREE.Vector3());
  const escala = config.modelo.altura / (caja.max.y - caja.min.y);
  const soporte = new THREE.Group();
  soporte.rotation.x = Math.PI / 2;
  soporte.scale.setScalar(escala);
  modelo.position.sub(new THREE.Vector3(centro.x, caja.min.y, centro.z));
  soporte.add(modelo);
  // Las luces y sus objetivos comparten el espacio del personaje, con Y arriba.
  soporte.add(new THREE.HemisphereLight(0xe7e9ff, 0x675076, 1.2));
  for (const [color, intensidad, x, y, z] of [
    [0xffd8ae, 2.75, 2, 3, 3],
    [0x639bff, 2.6, -2, 1.1, -2],
    [0xd79cff, 2.1, 2, 2, -2],
  ]) {
    const luz = new THREE.DirectionalLight(color, intensidad);
    luz.position.set(x, y, z);
    soporte.add(luz, luz.target);
  }
  const entradaGrupo = new THREE.Group();
  const { x, y, z } = config.modelo.desplazamiento;
  entradaGrupo.position.set(x, y, z);
  entradaGrupo.add(soporte, crearSombra());
  entradaGrupo.scale.setScalar(0);
  return { grupo: entradaGrupo, huesos };
}

function crearSombra() {
  const lienzo = document.createElement('canvas');
  lienzo.width = lienzo.height = 64;
  const pincel = lienzo.getContext('2d');
  const radial = pincel.createRadialGradient(32, 32, 2, 32, 32, 32);
  radial.addColorStop(0, 'rgba(5, 11, 22, 0.46)');
  radial.addColorStop(0.55, 'rgba(5, 11, 22, 0.23)');
  radial.addColorStop(1, 'rgba(5, 11, 22, 0)');
  pincel.fillStyle = radial;
  pincel.fillRect(0, 0, 64, 64);
  const sombra = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.35), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(lienzo), transparent: true, depthWrite: false, toneMapped: false,
  }));
  sombra.position.z = 0.001;
  return sombra;
}


function actualizarEstado(nuevo) {
  estado = nuevo;
  const visible = nuevo === 'detectado';
  elemento('guia').hidden = visible;
  elemento('seguimiento').textContent = nuevo === 'perdido' ? 'Vuelva a enfocar la tarjeta' : 'Enfoque la tarjeta';
  for (const id of [...categorias.slice(0, -1), 'recuerdo', 'repetir']) elemento(id).disabled = !visible;
  mezclador.timeScale = Number(visible);
  if (!visible) {
    mostrarPanel(null);
    actualizarSubtitulo(null, 0);
  }
  const cambio = visible ? audio.contexto.resume() : audio.contexto.suspend();
  void cambio.catch(error => informar('No se pudo cambiar el estado del sonido.', error));
}

function mostrarPanel(panel) {
  for (const id of categorias) {
    const abierto = panel === id;
    elemento('panel-' + id).hidden = !abierto;
    elemento(id).setAttribute('aria-expanded', String(abierto));
  }
}

function iniciarRender(grupo) {
  const lienzo = ar.renderer.domElement;
  let anterior = audio.tiempo;
  ar.renderer.setAnimationLoop(() => {
    if (estado === 'detectado' && audio.contexto.state === 'running') {
      const reloj = audio.tiempo;
      const enSeguimiento = ar.controller.trackingStates[0]?.isTracking;
      lienzo.style.opacity = enSeguimiento === false ? '0' : '1';
      entrada = Math.min(entrada + (reloj - anterior) / 0.4, 1);
      grupo.scale.setScalar(THREE.MathUtils.smoothstep(entrada, 0, 1));
      actualizarLinea(reloj, anterior);
      anterior = reloj;
    }
    ar.renderer.render(ar.scene, ar.camera);
    if (depurar) {
      const t = secuencia ? Math.max(0, audio.tiempo - secuencia.inicio) : 0;
      const tramo = tramoEn(secuencia?.plan, t);
      const capa = cara.capas.at(-1);
      elemento('debug').textContent = [
        estado, 'Fragmento ' + (tramo?.id ?? '—'), 'Clip ' + accion.getClip().name,
        'Expresión ' + (capa?.etiqueta ?? '—'), 'Secuencia ' + t.toFixed(2) + ' s',
        'Partículas vivas ' + efectos.particulas.length, ultimoError,
      ].filter(Boolean).join('\n');
    }
  });
}

const inicioConfig = pedir('./config/experiencia.json').then(respuesta => respuesta.json());
inicioConfig.then(datos => {
  elemento('titulo').textContent = datos.bienvenida.titulo;
  elemento('introduccion').textContent = datos.bienvenida.texto;
  elemento('permiso-camara').textContent = datos.bienvenida.permiso_camara;
}).catch(error => informar('No se pudo cargar la configuración.', error));

function opcionesSeguimiento(seguimiento) {
  const opciones = { ...seguimiento };
  for (const [parametro, clave] of [
    ['minCF', 'filterMinCF'], ['beta', 'filterBeta'],
    ['warmup', 'warmupTolerance'], ['miss', 'missTolerance'],
  ]) {
    const texto = parametros.get(parametro)?.trim();
    if (!texto) continue;
    const valor = Number(texto);
    if (!Number.isFinite(valor) || valor < 0) continue;
    if (parametro === 'minCF' && valor === 0) continue;
    if ((parametro === 'warmup' || parametro === 'miss') && !Number.isInteger(valor)) continue;
    opciones[clave] = valor;
  }
  return opciones;
}

async function iniciar() {
  const boton = elemento('iniciar');
  const mensaje = elemento('mensaje');
  boton.disabled = true;
  mensaje.hidden = false;
  mensaje.textContent = 'Preparando la experiencia…';
  let flujo, objetivo, fase = 'compatibilidad';
  try {
    if (!window.isSecureContext) {
      fase = 'https';
      throw new Error('Contexto inseguro.');
    }
    if (!navigator.mediaDevices?.getUserMedia ||
        (!window.AudioContext && !window.webkitAudioContext) ||
        !document.createElement('canvas').getContext('webgl2')) {
      throw new Error('Se requieren acceso a cámara, Web Audio y WebGL 2.');
    }
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    audio = new AudioExperiencia(new Audio(), pedir);
    ajustarSonido();
    await audio.contexto.resume();
    fase = 'recursos';
    const datosConfig = await inicioConfig;
    const archivoMarcador = './assets/marcador/' + TARJETAS[datosConfig.tarjeta_predeterminada];
    const recursoMarcador = pedir(archivoMarcador).then(respuesta => respuesta.blob())
      .catch(error => { throw new Error('No se pudo cargar el archivo de la tarjeta (tarjeta.mind).', { cause: error }); });
    const [datos, datosCara, biblioteca, texto, gltf, marcador, { MindARThree }] = await Promise.all([
      inicioConfig,
      pedir('./assets/modelo/caras_clips_f4.json').then(respuesta => respuesta.json()),
      pedir('./config/expresiones.json').then(respuesta => respuesta.json()),
      pedir('./config/guion.json').then(respuesta => respuesta.json()),
      new GLTFLoader().loadAsync(new URL('./assets/modelo/Malvavisco_Dev_F4.glb', import.meta.url).href),
      recursoMarcador,
      import('./vendor/mindar-image-three.prod.js'),
    ]);
    config = datos;
    curvas = datosCara;
    expresiones = biblioteca;
    guion = texto;
    const { grupo, huesos } = prepararModelo(gltf);
    const clips = ['Idle', 'Conversacion', ...guion.fragmentos.map(item => item.gesto),
      ...guion.cierre.map(item => item.gesto), 'Baile_01', 'Baile_02'];
    for (const clip of clips) if (!acciones.has(clip)) throw new Error('Falta el clip ' + clip);
    prepararControles();
    void audio.voz(elemento('voz').value).catch(() => {});
    void audio.buffer('musica_suave.mp3').catch(() => {});
    objetivo = URL.createObjectURL(marcador);
    fase = 'camara';
    flujo = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment' } });
    fase = 'seguimiento';
    ar = new MindARThree({
      container: camara, imageTargetSrc: objetivo, uiLoading: 'no', uiScanning: 'no', uiError: 'no',
      ...opcionesSeguimiento(config.seguimiento),
    });
    // MindAR descarta el error de permiso. Se le entrega el flujo que ya abrió la aplicación.
    ar._startVideo = async () => {
      const video = document.createElement('video');
      video.autoplay = true;
      video.muted = true;
      video.playsInline = true;
      video.style.position = 'absolute';
      video.style.zIndex = '-2';
      ar.video = video;
      camara.append(video);
      video.srcObject = flujo;
      await video.play();
    };
    const { renderer } = ar;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.useLegacyLights = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    const ancla = ar.addAnchor(0);
    ancla.group.add(grupo);
    efectos = new Efectos(ancla.group, ar.camera,
      huesos.mixamorigLeftHand, huesos.mixamorigRightHand, huesos.mixamorigHead);
    elegirClip('Idle');
    ancla.onTargetFound = () => {
      const primeraVez = !detectadoAntes;
      detectadoAntes = true;
      actualizarEstado('detectado');
      if (primeraVez && config.inicio_automatico) void reproducir('recuerdo', true);
    };
    ancla.onTargetLost = () => {
      renderer.domElement.style.opacity = '0';
      actualizarEstado('perdido');
    };
    await ar.start();
    if (estado === 'en espera') actualizarEstado('buscando');
    ultimoError = '';
    elemento('bienvenida').hidden = true;
    elemento('controles').hidden = false;
    iniciarRender(grupo);
  } catch (error) {
    void audio?.contexto.close().catch(() => {});
    flujo?.getTracks().forEach(pista => pista.stop());
    const permiso = ['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error?.name);
    const mensajes = {
      https: 'Abra la experiencia mediante HTTPS para usar la cámara.',
      compatibilidad: 'Este navegador no es compatible. Pruebe con un navegador actualizado.',
      recursos: error?.cause ? error.message : 'No se pudieron cargar los recursos de la experiencia.',
      camara: permiso ? 'Permiso de cámara denegado. Habilítelo en el navegador y vuelva a intentarlo.' :
        'No se pudo abrir la cámara. Compruebe que esté disponible.',
      seguimiento: 'No se pudo iniciar el seguimiento de la tarjeta.',
    };
    informar(mensajes[fase], error?.cause ?? error);
    if (ar) {
      ar.controller?.stopProcessVideo();
      ar.renderer.dispose();
      camara.replaceChildren();
    }
    boton.textContent = 'Reintentar';
    boton.onclick = () => location.reload();
    boton.disabled = false;
  } finally {
    if (objetivo) URL.revokeObjectURL(objetivo);
    if (!elemento('bienvenida').hidden) elemento('guia').hidden = true;
  }
}


function prepararControles() {
  const opciones = {
    bailar: [
      ['Paso Dev', () => gestoManual('Baile_01')],
      ['Cumbia del Código', () => gestoManual('Baile_02')],
      ['Fiesta Malvavisco', () => gestoManual('Baile_03')],
    ],
    expresiones: [
      ...['sonrisa', 'risa', 'sorpresa', 'rubor', 'besito', 'ternura', 'sonrisa_ojos_cerrados'].map(nombre => [
        nombre === 'besito' ? 'Besito (expresión)' : expresiones[nombre].etiqueta,
        () => cara.elegir(nombre, nombre === 'risa' ? 1.5 : 2.2),
      ]),
      ['Guiñar', () => {
        cara.elegir(guinoIzquierdo ? 'guino_izq' : 'guino_der', 0.65);
        guinoIzquierdo = !guinoIzquierdo;
      }],
    ],
    hablar: [
      ['Saludo', () => reproducir('saludo')],
      ['Mensaje completo', () => reproducir('mensaje')],
      ['Frases bonitas', () => reproducir('frase')],
      ['Despedida', () => reproducir('despedida')],
    ],
    sorpresa: [
      ['Corazón animado', () => gestoManual('Entregar_Corazon', Infinity, 'rubor')],
      ['Besito', () => gestoManual('Besito', Infinity, 'besito')],
      ['Abrazo', () => gestoManual('Abrazo', Infinity, 'ternura')],
    ],
    celebrar: [
      ['Baile de celebración', () => gestoManual('Celebracion', 8, 'alegria')],
      ['Corazones y partículas', () => efectos.lanzar('celebrar')],
    ],
  };
  for (const [panel, items] of Object.entries(opciones)) {
    for (const [etiqueta, elegir] of items) {
      const boton = document.createElement('button');
      boton.textContent = etiqueta;
      boton.onclick = () => {
        mostrarPanel(null);
        elemento(panel).focus();
        void elegir();
      };
      elemento('panel-' + panel).append(boton);
    }
  }
  const vozURL = parametros.get('voz')?.toUpperCase();
  elemento('voz').value = [...elemento('voz').options].some(opcion => opcion.value === vozURL)
    ? vozURL : config.voz_predeterminada;
}

elemento('iniciar').onclick = iniciar;
elemento('recuerdo').onclick = () => { mostrarPanel(null); void reproducir('recuerdo', true); };
elemento('repetir').onclick = () => { mostrarPanel(null); void reproducir('recuerdo', true); };
elemento('volumen').oninput = ajustarSonido;
elemento('musica').onchange = () => { ajustarSonido(); mostrarPanel(null); elemento('sonido').focus(); };
elemento('voz').onchange = () => {
  void audio.voz(elemento('voz').value).catch(() => {});
  mostrarPanel(null);
  elemento('sonido').focus();
};
for (const id of categorias) {
  elemento(id).onclick = () => mostrarPanel(elemento('panel-' + id).hidden ? id : null);
}
if (depurar) elemento('debug').hidden = false;

