import { MathUtils } from 'three';

const { clamp, lerp } = MathUtils;
const nombresVisema = { A: 'Boca_A', E: 'Boca_E', I: 'Boca_I', O: 'Boca_O', U: 'Boca_U', M: 'Boca_M', F: 'Boca_I' };
const LABIOS = { techo: 0.68, ataque: 0.04, liberacion: 0.08, anticipacion: 0.05,
  sonrisa: 0.20, variacion: 0.08, cierre: 0.68, reposo: 0.25 };
const expresionesSonrientes = new Set(['sonrisa', 'alegria', 'ternura', 'gratitud']);
const esperaParpadeo = () => 2.5 + Math.random() * 3.5;

function normalizar(cara, claves, maximo = 1) {
  const suma = claves.reduce((total, clave) => total + (cara[clave] ?? 0), 0);
  if (suma > maximo) for (const clave of claves) cara[clave] = (cara[clave] ?? 0) * maximo / suma;
  return Math.min(suma, maximo);
}

export class Cara {
  constructor(morphs, curvas, expresiones, cabeza) {
    Object.assign(this, { morphs, curvas, expresiones, cabeza });
    this.bocas = [...morphs.keys()].filter(clave => clave.startsWith('Boca_'));
    this.ojos = [...morphs.keys()].filter(clave => clave !== 'Ojos_Abiertos' &&
      (clave.startsWith('Ojos_') || clave.startsWith('Guino_')));
    this.labios = {};
    this.envolvente = 0;
    this.parpadeo = esperaParpadeo();
    this.capas = [];
  }

  elegir(nombre, duracion = Infinity, prioridadVoz = false) {
    if (this.capas.at(-1)?.nombre === nombre && duracion === Infinity && nombre) return;
    for (const capa of this.capas) capa.duracion = Math.min(capa.duracion, capa.edad);
    if (nombre) this.capas.push({ nombre, edad: 0, duracion, peso: 0, prioridadVoz, ...this.expresiones[nombre] });
  }

  restaurarCabeza() {
    if (this.poseCabeza) this.cabeza.quaternion.copy(this.poseCabeza);
    this.poseCabeza = null;
  }

  actualizar(dt, acciones, visema, hablando) {
    const cara = {};
    for (const [nombre, accion] of acciones) {
      if (!accion.isScheduled()) continue;
      const { fps, fotogramas, curvas } = this.curvas[nombre];
      const cuadro = clamp(accion.time * fps, 0, fotogramas);
      const base = Math.floor(cuadro);
      for (const [clave, pista] of Object.entries(curvas)) {
        cara[clave] = (cara[clave] ?? 0) + accion.getEffectiveWeight() *
          lerp(pista[base], pista[Math.min(base + 1, pista.length - 1)], cuadro - base);
      }
    }
    let risa = 0, bloqueo = 0;
    for (const capa of this.capas) {
      capa.edad += dt;
      const objetivo = Number(capa.edad < capa.duracion);
      capa.peso += clamp(objetivo - capa.peso, -dt / 0.25, dt / 0.25);
      const claves = { ...capa.claves };
      const modificaOjos = capa.nombre === 'sonrisa_ojos_cerrados' ||
        'Ojos_Abiertos' in claves || this.ojos.some(clave => clave in claves);
      if (modificaOjos) {
        for (const clave of ['Ojos_Abiertos', ...this.ojos]) claves[clave] ??= 0;
      }
      if (this.bocas.some(clave => clave in claves)) {
        for (const clave of this.bocas) claves[clave] ??= 0;
      }
      if (capa.anim === 'risa') {
        const pulso = (1 - Math.cos(capa.edad * 8 * Math.PI)) / 2;
        claves.Boca_A = 0.12 + pulso * 0.72;
        risa += pulso * capa.peso * 0.11;
      }
      for (const [clave, peso] of Object.entries(claves)) {
        cara[clave] = lerp(cara[clave] ?? 0, peso, capa.peso);
      }
      if (!capa.boca_libre && !capa.prioridadVoz) bloqueo = lerp(bloqueo, 1, capa.peso);
      else bloqueo = lerp(bloqueo, 0, capa.peso);
    }
    this.capas = this.capas.filter(capa => capa.peso > 0 || capa.edad < capa.duracion);

    // La voz del guion tiene prioridad durante cada tramo hablado.
    const { actual, siguiente, tiempo } = visema ?? {};
    const objetivoVoz = Number(hablando) * (1 - bloqueo);
    this.envolvente += (objetivoVoz - this.envolvente) *
      (1 - Math.exp(-dt / (objetivoVoz > this.envolvente ? LABIOS.ataque : LABIOS.liberacion)));
    const sonrisa = this.capas.reduce((peso, capa) =>
      expresionesSonrientes.has(capa.nombre) ? Math.max(peso, capa.peso) : peso, 0);
    const forma = evento => {
      const [inicio, letra, intensidad] = evento ?? [0, 'reposo', 0];
      if (letra === 'M') return { Boca_M: LABIOS.cierre };
      if (letra === 'reposo') return { Boca_M: LABIOS.reposo };
      const variacion = 1 + LABIOS.variacion * Math.sin(inicio * 37.719);
      const nivel = clamp(intensidad * variacion, 0, 1) * LABIOS.techo * (letra === 'F' ? 0.5 : 1);
      const pesos = { Boca_E: LABIOS.sonrisa * sonrisa };
      const boca = nombresVisema[letra];
      if (boca) pesos[boca] = Math.max(pesos[boca] ?? 0, nivel);
      normalizar(pesos, this.bocas, LABIOS.techo);
      return pesos;
    };
    const presente = forma(actual);
    const futuro = forma(siguiente);
    const mezcla = siguiente && siguiente !== actual
      ? clamp(1 - (siguiente[0] - tiempo) / LABIOS.anticipacion, 0, 1) : 0;
    for (const boca of this.bocas) {
      const objetivo = hablando ? lerp(presente[boca] ?? 0, futuro[boca] ?? 0, mezcla)
        : (boca === 'Boca_M' ? LABIOS.reposo : 0);
      const previo = this.labios[boca] ?? 0;
      this.labios[boca] = lerp(previo, objetivo, 1 - Math.exp(-dt /
        (objetivo > previo ? LABIOS.ataque : LABIOS.liberacion)));
    }
    normalizar(this.labios, this.bocas, LABIOS.techo);
    for (const boca of this.bocas) cara[boca] = lerp(cara[boca] ?? 0, this.labios[boca], this.envolvente);

    this.parpadeo -= dt;
    if (this.parpadeo <= 0) {
      const libre = (cara.Ojos_Abiertos ?? 0) > 0.9 && this.ojos.every(clave => (cara[clave] ?? 0) < 0.001);
      if (this.parpadeo <= -0.15 || !libre) this.parpadeo = esperaParpadeo();
      else cara.Ojos_Cerrados = Math.sin(-this.parpadeo * Math.PI / 0.15);
    }
    const alternativos = normalizar(cara, this.ojos);
    cara.Ojos_Abiertos = Math.min(cara.Ojos_Abiertos ?? 0, 1 - alternativos);
    normalizar(cara, this.bocas);
    for (const [clave, destinos] of this.morphs) {
      const peso = clamp(cara[clave] ?? 0, 0, 1);
      for (const [influencias, indice] of destinos) influencias[indice] = peso;
    }
    if (this.cabeza && risa > 0) {
      this.poseCabeza = this.cabeza.quaternion.clone();
      this.cabeza.rotateX(-risa);
    }
  }
}

