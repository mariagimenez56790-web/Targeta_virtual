import { visemaEn } from './secuencia.mjs';

export class AudioExperiencia {
  constructor(contexto, pedir) {
    this.contexto = contexto;
    this.pedir = pedir;
    this.salida = contexto.createGain();
    this.salida.connect(contexto.destination);
    this.interruptorMusica = contexto.createGain();
    this.interruptorMusica.connect(this.salida);
    this.recursos = new Map();
    this.fuentes = new Set();
  }

  get tiempo() { return this.contexto.currentTime; }

  volumen(valor) { this.salida.gain.setTargetAtTime(valor, this.tiempo, 0.025); }
  musicaActiva(activa) { this.interruptorMusica.gain.setTargetAtTime(Number(activa), this.tiempo, 0.035); }

  cargar(archivo, convertir) {
    if (!this.recursos.has(archivo)) {
      this.recursos.set(archivo, this.pedir('./assets/audio/' + archivo).then(convertir).catch(error => {
        this.recursos.delete(archivo);
        throw error;
      }));
    }
    return this.recursos.get(archivo);
  }

  buffer(archivo) {
    return this.cargar(archivo, async respuesta => this.contexto.decodeAudioData(await respuesta.arrayBuffer()));
  }

  voz(id) {
    const base = 'mensaje_' + id;
    return Promise.all([this.buffer(base + '.mp3'), this.cargar(base + '.compacto.json', respuesta => respuesta.json())]);
  }

  fuente(buffer, destino) {
    const fuente = this.contexto.createBufferSource();
    fuente.buffer = buffer;
    fuente.connect(destino);
    this.fuentes.add(fuente);
    fuente.onended = () => {
      fuente.disconnect();
      this.fuentes.delete(fuente);
    };
    return fuente;
  }

  programar(plan, inicio, buffer, musica) {
    for (const tramo of plan.pistas) {
      this.fuente(buffer, this.salida).start(inicio + tramo.desde, tramo.offset, tramo.duracion);
    }
    if (!musica) return;
    const ganancia = this.contexto.createGain();
    const terminar = inicio + plan.finVoz;
    const fundido = Math.min(2, plan.finVoz / 2);
    ganancia.gain.setValueAtTime(0, inicio);
    ganancia.gain.linearRampToValueAtTime(1, inicio + fundido);
    ganancia.gain.setValueAtTime(1, terminar - fundido);
    ganancia.gain.linearRampToValueAtTime(0, terminar);
    ganancia.connect(this.interruptorMusica);
    const fuente = this.fuente(musica, ganancia);
    const desconectar = fuente.onended;
    fuente.onended = () => {
      desconectar();
      ganancia.disconnect();
    };
    fuente.loop = true;
    fuente.start(inicio);
    fuente.stop(terminar);
  }

  detener() {
    for (const fuente of this.fuentes) {
      fuente.stop();
      fuente.disconnect();
    }
    this.fuentes.clear();
  }
}

export function tramoEn(plan, t) {
  return plan?.pistas.find(pista => t >= pista.desde && t < pista.hasta);
}

export function labiosEn(plan, t, visemas) {
  const tramo = tramoEn(plan, t);
  if (!tramo) return undefined;
  const tiempo = tramo.offset + t - tramo.desde;
  const actual = visemaEn(visemas, tiempo);
  if (!actual) return undefined;
  const siguiente = visemaEn(visemas, tiempo + 0.05);
  return { actual, siguiente, tiempo };
}

