export function construirSecuencia(guion, voz, clips, modo, indiceFrase = 0) {
  const todos = guion.fragmentos.map(fragmento => fragmento.id);
  const ids = {
    recuerdo: todos, mensaje: todos, saludo: guion.saludo, despedida: guion.despedida,
    frase: [guion.frases_bonitas[indiceFrase % guion.frases_bonitas.length]],
  }[modo];
  const tiempos = new Map(voz.fragmentos.map(fragmento => [fragmento.id, fragmento]));
  const origen = tiempos.get(ids[0]).inicio;
  const pistas = ids.map(id => {
    const fragmento = guion.fragmentos.find(item => item.id === id);
    const { inicio, fin } = tiempos.get(id);
    return { ...fragmento, desde: inicio - origen, hasta: fin - origen, offset: inicio, duracion: fin - inicio };
  });
  const eventos = [];
  for (const [i, pista] of pistas.entries()) {
    const { gesto, cara, desde, efecto } = pista;
    eventos.push({ t: desde, gesto, cara });
    const limite = pistas[i + 1]?.desde ?? Infinity;
    if (efecto && modo === 'recuerdo') {
      for (const [nombre, tiempo] of Object.entries(clips[gesto].eventos)) {
        if (desde + tiempo < limite) eventos.push({ t: desde + tiempo, efecto: nombre });
      }
    }
  }
  const ultima = pistas.at(-1);
  const finVoz = ultima.hasta;
  const datosUltimo = clips[ultima.gesto];
  let duracion = Math.max(finVoz, ultima.desde + (datosUltimo.bucle ? 0 : datosUltimo.duracion));
  const cierre = modo === 'recuerdo' ? guion.cierre : modo === 'despedida' ? guion.cierre.slice(0, 1) : [];
  for (const paso of cierre) {
    eventos.push({ t: duracion, gesto: paso.gesto, cara: paso.cara });
    // Termine la despedida en su pose de reposo antes del baile.
    const lapso = clips[paso.gesto].bucle ? paso.duracion : clips[paso.gesto].duracion;
    if (paso.gesto === 'Baile_03') {
      for (const fraccion of [0.08, 0.35, 0.65]) {
        eventos.push({ t: duracion + lapso * fraccion, efecto: 'celebrar_cierre' });
      }
    }
    duracion += lapso;
  }
  eventos.push({ t: duracion, gesto: 'Idle', cara: null });
  return { pistas, eventos, duracion, finVoz };
}

export function visemaEn(visemas, tiempo) {
  let inferior = 0, superior = visemas.length;
  while (inferior < superior) {
    const medio = (inferior + superior) >>> 1;
    if (visemas[medio][0] <= tiempo) inferior = medio + 1;
    else superior = medio;
  }
  return visemas[inferior - 1];
}

