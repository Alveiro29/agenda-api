/* ─────────────────────────────────────────────────────────────
   MOTOR DE RENTABILIDAD DE INFLUENCERS
   Hecho a pulso: sin librerías, funciones puras, corre igual en Node
   y dentro de un Cloudflare Worker.

   La idea central: un influencer NO se mide por likes. Se mide por
   cuánto dinero deja a la marca después de pagar todo lo que costó,
   comparado con lo que habría dejado gastar ese mismo dinero en pauta.

   El análisis tiene 9 capas, de lo más superficial a lo que decide:

     1. Costo real      → lo que de verdad costó (no solo el fee)
     2. Audiencia       → qué parte de su audiencia le sirve a ESTA marca
     3. Engagement      → calidad de la atención (no cantidad)
     4. Medios          → cuánto habría costado ese alcance en pauta
     5. Embudo          → dónde se pierde la gente y por qué
     6. Rentabilidad    → dinero directo, con rebote y a 12 meses
     7. Equilibrio      → cuántas pacientes hacían falta / fee máximo
     8. Afinidad (fit)  → si conviene a la marca más allá del dinero
     9. Veredicto       → renovar, ajustar o cortar, con razones

   Dos formas de usarlo:
     analizarCampana(marca, campana)  → DESPUÉS: con datos reales
     proyectar(marca, propuesta)      → ANTES: ¿cuánto le pago?

   El perfil de la marca (ver marcas/skinlab.js) es lo que adapta todo:
   el mismo influencer da números distintos para marcas distintas.
   ───────────────────────────────────────────────────────────── */

/* ═════════ utilidades ═════════ */

// División que nunca devuelve Infinity ni NaN: si no hay denominador,
// el indicador "no aplica" (null) en vez de mentir con un cero.
const div = (a, b) => (b > 0 && Number.isFinite(a) ? a / b : null);
const num = v => (Number.isFinite(+v) ? +v : 0);
const suma = (arr, f) => arr.reduce((t, x) => t + num(f(x)), 0);
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));
const redondear = (v, d = 2) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);

/* Tamaño de la cuenta. Importa porque el engagement "normal" baja a
   medida que la cuenta crece: un 3% es malo para una nano y excelente
   para una macro. Comparar sin tier es el error #1 al medir influencers. */
export function tierDe(seguidores) {
  const s = num(seguidores);
  if (s < 10_000) return 'nano';
  if (s < 100_000) return 'micro';
  if (s < 500_000) return 'mid';
  if (s < 1_000_000) return 'macro';
  return 'mega';
}

/* Servicio de la marca por id. Si la cita no dice servicio, se usa un
   "servicio promedio" ponderado por la mezcla: así nunca se valora una
   cita desconocida como si fuera la más cara (ni la más barata). */
function servicioPromedio(marca) {
  const s = marca.servicios;
  const totalMezcla = suma(s, x => x.mezcla) || 1;
  const p = f => suma(s, x => f(x) * x.mezcla) / totalMezcla;
  return {
    id: '_promedio',
    nombre: 'Servicio promedio',
    ticket: p(x => x.ticket),
    // margen ponderado por DINERO, no por citas: un relleno pesa más que una limpieza
    margen: div(p(x => x.ticket * x.margen), p(x => x.ticket)) ?? 0,
    visitas12m: p(x => x.visitas12m)
  };
}
const servicioDe = (marca, id) => marca.servicios.find(s => s.id === id) || servicioPromedio(marca);

/* Contribución de UNA visita: lo que queda después del costo directo.
   Ojo con el descuento del código: el costo de los insumos NO baja
   porque la paciente pagó menos. Por eso:
       contribución = lo cobrado − costo directo (que se calcula sobre la lista)
   y no "lo cobrado × margen", que esconde cuánto se come el descuento. */
function contribucionVisita(servicio, descuento = 0) {
  const cobrado = servicio.ticket * (1 - descuento);
  const costoDirecto = servicio.ticket * (1 - servicio.margen);
  return { cobrado, costoDirecto, contribucion: cobrado - costoDirecto };
}

/* ═════════ 1. COSTO REAL ═════════
   El fee es solo una parte. Lo que se suele olvidar:
   · cortesías: el tratamiento que se le regala. Se valora a COSTO
     (lo que de verdad le cuesta a la clínica), pero se reporta también
     a precio de lista porque es lo que el influencer "cree" que recibió
     y sirve para negociar.
   · comisión por cita: si se le paga por paciente que llega.
   · boost: si la marca pagó para promocionar el contenido del influencer.
   · gestión: horas del equipo (coordinar, revisar guiones, responder DMs). */
export function costoReal(marca, campana) {
  const c = campana.costos || {};
  const cortesias = (c.cortesias || []).map(x => {
    const s = servicioDe(marca, x.servicioId);
    const cant = num(x.cantidad) || 1;
    return {
      servicio: s.nombre,
      cantidad: cant,
      aCosto: Math.round(s.ticket * (1 - s.margen) * cant),
      aPrecioLista: s.ticket * cant
    };
  });
  const asistidas = (campana.conversiones?.citas || []).filter(x => x.estado === 'Asistida').length;

  const partidas = {
    fee: num(c.fee),
    cortesiasACosto: suma(cortesias, x => x.aCosto),
    produccion: num(c.produccion),
    boostPagado: num(c.boostPagado),
    gestion: num(c.gestion),
    comisiones: num(c.comisionPorCita) * asistidas
  };
  const total = Object.values(partidas).reduce((a, b) => a + b, 0);
  return {
    partidas,
    total,
    cortesias,
    valorPercibidoCortesias: suma(cortesias, x => x.aPrecioLista),
    // Qué % del costo es efectivo vs. especie: una campaña pagada casi toda
    // en tratamientos es mucho menos riesgosa para la caja.
    pctEnEspecie: div(partidas.cortesiasACosto, total)
  };
}

/* ═════════ 2. AUDIENCIA ═════════
   Pregunta: de cada 100 personas que ven al influencer, ¿cuántas
   podrían ser pacientes de ESTA clínica?

   relevancia = geo × género × edad × (1 − seguidores falsos)

   Se multiplican porque se asume que son independientes (una mujer de
   30 en Santiago sigue estando en Santiago). No es exacto, pero es lo
   mejor que permiten los Insights de Instagram, que dan cada dimensión
   por separado. */
function afinidadDimension(distribucion, pesos) {
  if (!distribucion || !Object.keys(distribucion).length) return null;
  let total = 0, cubierto = 0;
  for (const [segmento, share] of Object.entries(distribucion)) {
    const peso = pesos[segmento] ?? pesos.otras ?? pesos.otros ?? 0;
    total += num(share) * peso;
    cubierto += num(share);
  }
  // Si las shares no suman 1 (Instagram solo muestra el top 5 de ciudades),
  // el resto se valora con el peso de "otras".
  const resto = Math.max(0, 1 - cubierto);
  total += resto * (pesos.otras ?? pesos.otros ?? 0);
  return limitar(total, 0, 1);
}

export function calidadAudiencia(marca, influencer) {
  const a = influencer.audiencia || {};
  const obj = marca.audienciaObjetivo;
  // Ciudad es mejor dato que país para un negocio físico; si no hay, país.
  const geo = afinidadDimension(a.ciudades, obj.ciudades) ?? afinidadDimension(a.paises, obj.paises) ?? 0.5;
  const genero = afinidadDimension(a.genero, obj.genero) ?? 0.5;
  const edad = afinidadDimension(a.edades, obj.edades) ?? 0.5;
  const falsos = limitar(num(influencer.seguidoresSospechosos), 0, 1);
  const relevancia = geo * genero * edad * (1 - falsos);

  const avisos = [];
  if (!a.ciudades && !a.paises) avisos.push('Sin datos de ubicación: se asumió 50%. Pide captura de Insights → Audiencia.');
  if (falsos > 0.2) avisos.push(`~${Math.round(falsos * 100)}% de seguidores sospechosos: por encima del 20% suele indicar compra de seguidores.`);
  if (a.edades && num(a.edades['13-17']) > 0.1) avisos.push(`${Math.round(a.edades['13-17'] * 100)}% de su audiencia es menor de edad: no es público para procedimientos estéticos.`);
  if (geo < 0.4) avisos.push('Gran parte de su audiencia no puede llegar a las sucursales: el alcance se ve bien pero no se convierte.');

  return {
    geo: redondear(geo, 3),
    genero: redondear(genero, 3),
    edad: redondear(edad, 3),
    seguidoresSospechosos: falsos,
    relevancia: redondear(relevancia, 3),
    // "Seguidores útiles": la cifra honesta para comparar influencers.
    seguidoresUtiles: Math.round(num(influencer.seguidores) * relevancia),
    avisos
  };
}

/* ═════════ 3. ENGAGEMENT ═════════
   Tres lecturas distintas, de menos a más útil:
   · ER por alcance: (likes+comentarios+guardados+compartidos) / alcance.
     Se usa ALCANCE y no seguidores: el ER por seguidores premia a las
     cuentas que publican poco y castiga a las que llegan a no-seguidores.
   · ER ponderado: cada acción con el peso que le dio la marca.
     Es lo que separa "le dieron like porque es bonita" de "lo guardaron
     para hacérselo".
   · Intención: % de comentarios que son preguntas de compra. */
export function engagement(marca, campana) {
  const w = marca.pesosEngagement;
  const cs = campana.contenidos || [];
  const t = {
    alcance: suma(cs, x => x.alcance),
    impresiones: suma(cs, x => x.impresiones || x.alcance),
    likes: suma(cs, x => x.likes),
    comentarios: suma(cs, x => x.comentarios),
    comentariosIntencion: suma(cs, x => x.comentariosIntencion),
    guardados: suma(cs, x => x.guardados),
    compartidos: suma(cs, x => x.compartidos),
    respuestasStory: suma(cs, x => x.respuestasStory),
    visitasPerfil: suma(cs, x => x.visitasPerfil),
    clicsEnlace: suma(cs, x => x.clicsEnlace)
  };
  const interacciones = t.likes + t.comentarios + t.guardados + t.compartidos;
  const puntos =
    t.likes * w.like +
    // los comentarios con intención ya están dentro de "comentarios": se suma solo el extra
    t.comentarios * w.comentario +
    t.comentariosIntencion * (w.comentarioIntencion - w.comentario) +
    t.guardados * w.guardado +
    t.compartidos * w.compartido +
    t.respuestasStory * w.respuestaStory +
    t.visitasPerfil * w.visitaPerfil +
    t.clicsEnlace * w.clicEnlace;

  const tier = tierDe(campana.influencer?.seguidores);
  const erEsperado = marca.benchmarks.erPorTier[tier];
  const erAlcance = div(interacciones, t.alcance);

  // Retención de video promedio ponderada por reproducciones: un reel de
  // 100k vistas con 20% de retención pesa más que uno de 2k con 60%.
  const videos = cs.filter(x => x.reproducciones && x.retencionPromedio != null);
  const retencion = div(suma(videos, x => x.reproducciones * x.retencionPromedio), suma(videos, x => x.reproducciones));

  // Frecuencia: impresiones / alcance. Arriba de ~2.5 la gente ya lo vio
  // demasiadas veces; abajo de 1.2 casi nadie lo vio dos veces (poca recordación).
  const frecuencia = div(t.impresiones, t.alcance);

  return {
    totales: t,
    tier,
    erAlcance: redondear(erAlcance, 4),
    erEsperado,
    // >1 = mejor que lo normal para su tamaño
    indiceVsTier: redondear(div(erAlcance, erEsperado), 2),
    erPonderado: redondear(div(puntos, t.alcance), 4),
    tasaGuardado: redondear(div(t.guardados, t.alcance), 4),
    tasaCompartido: redondear(div(t.compartidos, t.alcance), 4),
    // guardados + compartidos sobre likes: la "profundidad" del interés.
    // En estética, > 0.25 es contenido que la gente quiere hacerse.
    profundidad: redondear(div(t.guardados + t.compartidos, t.likes), 3),
    intencion: redondear(div(t.comentariosIntencion, t.comentarios), 3),
    retencionVideo: redondear(retencion, 3),
    frecuencia: redondear(frecuencia, 2),
    porContenido: cs.map(x => ({
      tipo: x.tipo,
      fecha: x.fecha,
      alcance: num(x.alcance),
      er: redondear(div(num(x.likes) + num(x.comentarios) + num(x.guardados) + num(x.compartidos), x.alcance), 4),
      clics: num(x.clicsEnlace),
      ctr: redondear(div(x.clicsEnlace, x.alcance), 4)
    }))
  };
}

/* ═════════ 4. VALOR DE MEDIOS ═════════
   ¿Cuánto habría costado comprar en Meta el mismo alcance ÚTIL?
   Se usa el alcance útil (alcance × relevancia) porque en la pauta sí
   se puede segmentar: comprar 1,000 impresiones a hombres de Santiago
   no tiene sentido para la clínica, así que no se le cuentan al influencer.

   Si el CPM efectivo del influencer < CPM de pauta → el alcance salió barato.
   Esto NO es rentabilidad (alcance no es dinero), es solo eficiencia. */
export function valorMedios(marca, costo, eng, aud) {
  const alcanceUtil = eng.totales.alcance * aud.relevancia;
  const impresionesUtiles = eng.totales.impresiones * aud.relevancia;
  const emv = (impresionesUtiles / 1000) * marca.benchmarks.cpm;
  const cpmEfectivo = div(costo.total, impresionesUtiles / 1000);
  return {
    alcanceUtil: Math.round(alcanceUtil),
    impresionesUtiles: Math.round(impresionesUtiles),
    emv: Math.round(emv),                               // valor equivalente en pauta
    cpmEfectivo: redondear(cpmEfectivo, 0),
    cpmPauta: marca.benchmarks.cpm,
    // 1.5 = el influencer dio 50% más impresiones útiles por peso que la pauta
    eficienciaVsPauta: redondear(div(marca.benchmarks.cpm, cpmEfectivo), 2)
  };
}

/* ═════════ 5. EMBUDO ═════════
   alcance → visita al perfil → clic (enlace/WhatsApp) → lead (escribe)
           → cita agendada → cita asistida

   Para cada paso se compara contra el embudo "sano" de la marca.
   El paso con PEOR desempeño relativo es el cuello de botella, y cada
   cuello tiene una causa típica distinta (ver DIAGNOSTICO_EMBUDO).
   Arreglar el cuello vale más que conseguir más alcance. */
const DIAGNOSTICO_EMBUDO = {
  alcanceAVisita: 'El contenido entretiene pero no genera curiosidad por la marca. Pide que mencione a la Dra. en los primeros 3 segundos y que la etiquete en pantalla, no solo en el texto.',
  visitaAClic: 'Llegan al perfil y no tocan nada. Revisa la bio de la clínica: enlace de reserva visible, destacado "Precios"/"Cómo reservar", y que el enlace del influencer lleve directo a /reservar.',
  clicALead: 'Tocan el enlace pero no escriben/reservan. Fricción en el paso final: página lenta, formulario largo o el WhatsApp tarda en responder. Mide el tiempo de primera respuesta.',
  leadACita: 'Escriben pero no agendan. Suele ser precio (esperaban otra cosa) o atención: guion de respuesta, enviar disponibilidad concreta y el código del influencer en el primer mensaje.',
  citaAAsistida: 'Agendan y no llegan. Recordatorio 24 h antes, pedir depósito para procedimientos caros, y revisar si el descuento atrae "cazadoras de ofertas".'
};

export function embudo(marca, campana, eng) {
  const conv = campana.conversiones || {};
  const citas = conv.citas || [];
  const validas = citas.filter(c => c.estado !== 'Cancelada');
  const etapas = {
    alcance: eng.totales.alcance,
    visitas: eng.totales.visitasPerfil,
    clics: eng.totales.clicsEnlace,
    leads: num(conv.leads),
    citas: validas.length,
    // para la tasa de asistencia solo cuentan las citas cuya fecha ya pasó:
    // una agendada para la semana que viene no es una inasistencia
    vencidas: citas.filter(c => c.estado === 'Asistida' || c.estado === 'No asistió').length,
    asistidas: citas.filter(c => c.estado === 'Asistida').length
  };
  const pasos = [
    ['alcanceAVisita', 'alcance', 'visitas'],
    ['visitaAClic', 'visitas', 'clics'],
    ['clicALead', 'clics', 'leads'],
    ['leadACita', 'leads', 'citas'],
    ['citaAAsistida', 'vencidas', 'asistidas']
  ].map(([clave, de, a]) => {
    const real = div(etapas[a], etapas[de]);
    const sano = marca.benchmarks.embudo[clave];
    return { paso: clave, de, a, real: redondear(real, 4), sano, indice: redondear(div(real, sano), 2) };
  });

  // Cuello = el paso con menor índice (solo entre los que tienen datos).
  const conDatos = pasos.filter(p => p.indice != null);
  const cuello = conDatos.length ? conDatos.reduce((m, p) => (p.indice < m.indice ? p : m)) : null;

  // Citas "en camino": agendadas que aún no ocurren. Se valoran con la
  // tasa de asistencia esperada para no castigar una campaña que terminó ayer.
  const pendientes = citas.filter(c => c.estado === 'Agendada').length;

  return {
    etapas,
    pasos,
    conversionTotal: redondear(div(etapas.asistidas, etapas.alcance), 6),
    // menos de 90% de lo normal para considerarlo cuello (abajo de eso es ruido)
    cuello: cuello && cuello.indice < 0.9 ? { ...cuello, diagnostico: DIAGNOSTICO_EMBUDO[cuello.paso] } : null,
    pendientes,
    nuevasAsistidas: citas.filter(c => c.estado === 'Asistida' && c.pacienteNueva !== false).length
  };
}

/* ═════════ 6. RENTABILIDAD ═════════
   Tres niveles de ROI, cada uno más generoso y menos seguro que el anterior.
   El veredicto se apoya en el tercero, pero el primero es el que no miente:

   a) DIRECTO  → solo citas asistidas con código/enlace del influencer.
   b) + REBOTE → suma un % de las citas extra que hubo en la ventana
                 (vs. lo normal) y que no usaron código. Hay gente que vio
                 el reel y escribió "vi a fulana" sin el código.
   c) 12 MESES → suma lo que esas pacientes NUEVAS van a volver a gastar
                 (sesiones del paquete, mantenimiento), con descuento de
                 confianza. Es la razón de ser del marketing de una clínica:
                 la primera cita casi nunca paga la adquisición.

   ROI  = (contribución − costo) / costo   → 0.5 = ganaste 50 centavos por peso
   ROAS = ingresos / costo                 → lo que reportan las agencias; ignora márgenes */
export function rentabilidad(marca, campana, costo, emb) {
  const conv = campana.conversiones || {};
  const desc = num(campana.costos?.descuentoCodigo);
  const eco = marca.economia;

  // a) Directo: citas asistidas
  let ingresos = 0, contribucion = 0, descuentoRegalado = 0;
  const porServicio = {};
  for (const c of (conv.citas || []).filter(x => x.estado === 'Asistida')) {
    const s = servicioDe(marca, c.servicioId);
    // Si se registró el monto real cobrado, manda ese; si no, lista − descuento.
    const d = c.codigo === false ? 0 : desc;
    const v = contribucionVisita(s, d);
    const cobrado = c.monto != null ? num(c.monto) : v.cobrado;
    const contrib = cobrado - v.costoDirecto;
    ingresos += cobrado;
    contribucion += contrib;
    descuentoRegalado += s.ticket - cobrado;
    const k = s.nombre;
    porServicio[k] ??= { citas: 0, ingresos: 0, contribucion: 0 };
    porServicio[k].citas++;
    porServicio[k].ingresos += cobrado;
    porServicio[k].contribucion += contrib;
  }

  // Pipeline: agendadas que aún no ocurren × tasa de asistencia
  const prom = servicioPromedio(marca);
  const vProm = contribucionVisita(prom, desc);
  const contribPendiente = emb.pendientes * eco.tasaAsistencia * vProm.contribucion;

  // b) Rebote (halo): citas por encima de lo normal en la ventana, sin código
  const base = conv.baseline;
  let citasHalo = 0;
  if (base && base.citasPorSemana != null && base.semanas && base.citasObservadas != null) {
    const esperadas = base.citasPorSemana * base.semanas;
    const extra = base.citasObservadas - esperadas - emb.etapas.asistidas;
    citasHalo = Math.max(0, extra) * eco.factorHalo;
  }
  // Las de rebote pagan precio completo (no usaron código)
  const contribHalo = citasHalo * contribucionVisita(prom, 0).contribucion;

  // c) LTV a 12 meses de las pacientes nuevas (directas + rebote)
  // visitas futuras = (visitas12m − 1) porque la primera ya se contó.
  // Se usa el servicio de entrada de cada paciente: quien entra por toxina
  // vuelve a los 4-6 meses; quien entra por relleno, menos.
  let ltv = 0;
  for (const c of (conv.citas || []).filter(x => x.estado === 'Asistida' && x.pacienteNueva !== false)) {
    const s = servicioDe(marca, c.servicioId);
    ltv += Math.max(0, s.visitas12m - 1) * contribucionVisita(s, 0).contribucion * eco.confianzaLTV;
  }
  ltv += citasHalo * Math.max(0, prom.visitas12m - 1) * contribucionVisita(prom, 0).contribucion * eco.confianzaLTV;

  const C = costo.total;
  const roi = x => redondear(div(x - C, C), 3);
  const directo = contribucion;
  const conRebote = directo + contribPendiente + contribHalo;
  const doceMeses = conRebote + ltv;

  return {
    ingresosDirectos: Math.round(ingresos),
    contribucionDirecta: Math.round(directo),
    descuentoRegalado: Math.round(descuentoRegalado),
    contribucionPendiente: Math.round(contribPendiente),
    citasRebote: redondear(citasHalo, 1),
    contribucionRebote: Math.round(contribHalo),
    ltvFuturo: Math.round(ltv),
    contribucionTotal12m: Math.round(doceMeses),
    porServicio,
    roas: redondear(div(ingresos, C), 2),
    roi: { directo: roi(directo), conRebote: roi(conRebote), doceMeses: roi(doceMeses) },
    // Lo que costó cada paciente nueva vs. lo que cuesta por pauta
    cpaPacienteNueva: redondear(div(C, emb.nuevasAsistidas), 0),
    cpaPauta: marca.benchmarks.cpaPacienteNueva,
    cpl: redondear(div(C, emb.etapas.leads), 0),
    cplPauta: marca.benchmarks.cpl
  };
}

/* ═════════ 7. PUNTO DE EQUILIBRIO Y FEE MÁXIMO ═════════
   Las dos preguntas que de verdad sirven para negociar:
   · ¿Cuántas pacientes nuevas hacían falta para no perder?
   · Con lo que trajo, ¿cuánto fue lo MÁXIMO que debimos pagarle
     para llegar al ROI mínimo de la marca? (base de la renegociación) */
export function equilibrio(marca, campana, costo, rent, emb) {
  const prom = servicioPromedio(marca);
  const desc = num(campana.costos?.descuentoCodigo);
  const eco = marca.economia;
  const primeraVisita = contribucionVisita(prom, desc).contribucion;
  const futuro = Math.max(0, prom.visitas12m - 1) * contribucionVisita(prom, 0).contribucion * eco.confianzaLTV;
  const objetivo = marca.umbrales.roiMinimo;

  // Costos que no son el fee (si se renegocia, esto se queda igual)
  const otros = costo.total - costo.partidas.fee;
  const feeMaximo = rent.contribucionTotal12m / (1 + objetivo) - otros;

  return {
    contribucionPorPacienteNueva: { primeraVisita: Math.round(primeraVisita), doceMeses: Math.round(primeraVisita + futuro) },
    pacientesParaNoPerder: {
      soloPrimeraVisita: primeraVisita > 0 ? Math.ceil(costo.total / primeraVisita) : null,
      conLTV: primeraVisita + futuro > 0 ? Math.ceil(costo.total / (primeraVisita + futuro)) : null
    },
    pacientesParaROIObjetivo: primeraVisita + futuro > 0 ? Math.ceil((costo.total * (1 + objetivo)) / (primeraVisita + futuro)) : null,
    pacientesLogradas: emb.nuevasAsistidas,
    feeMaximoRecomendado: Math.max(0, Math.round(feeMaximo)),
    feePagado: costo.partidas.fee
  };
}

/* ═════════ 8. AFINIDAD DE MARCA (FIT) ═════════
   Score 0-100. Un influencer puede ser rentable este mes y dañar la
   marca a largo plazo (o al revés: poco rentable, pero le da a la
   Dra. una credibilidad que la pauta no compra).

   Pesos:
     Audiencia relevante ...... 30   (de la capa 2)
     Calidad de engagement .... 20   (de la capa 3, vs. su tier)
     Credibilidad en el tema .. 15   (¿le creen cuando habla de piel?)
     Cumplimiento ............. 15   (disclosure + sin promesas médicas)
     Alineación de valores .... 10   (cualitativo del equipo)
     Calidad visual ........... 10   (cualitativo del equipo)

   Los cualitativos se califican 1-5 después de revisar su perfil. */
export function afinidad(marca, campana, aud, eng) {
  const q = campana.cualitativo || {};
  const cinco = v => (v == null ? 0.6 : limitar((num(v) - 1) / 4, 0, 1)); // 1→0, 5→1; sin dato = neutro

  // Audiencia: 45% de relevancia ya es muy buena para un negocio local
  const sAud = limitar(aud.relevancia / 0.45, 0, 1);
  // Engagement: índice vs tier (1 = normal) + profundidad + intención
  const sEng = limitar(
    0.5 * limitar((eng.indiceVsTier ?? 0) / 1.5, 0, 1) +
    0.3 * limitar((eng.profundidad ?? 0) / 0.3, 0, 1) +
    0.2 * limitar((eng.intencion ?? 0) / 0.15, 0, 1), 0, 1);

  // Credibilidad: tema principal del influencer + cualitativo
  const temas = (campana.influencer?.temas || []).map(t => t.toLowerCase());
  const afin = temas.some(t => marca.reglas.temasAfines.includes(t));
  const noAfin = temas.filter(t => marca.reglas.temasNoAfines.includes(t));
  const sCred = limitar(0.5 * (afin ? 1 : 0.3) + 0.5 * cinco(q.credibilidadTema) - (noAfin.length ? 0.5 : 0), 0, 1);

  // Cumplimiento: revisa el texto de cada contenido
  const hallazgos = [];
  let sinDisclosure = 0;
  for (const [i, c] of (campana.contenidos || []).entries()) {
    const texto = `${c.texto || ''} ${c.guion || ''}`;
    if (marca.reglas.exigeDisclosure && c.tieneDisclosure !== true && !marca.reglas.disclosure.test(texto)) sinDisclosure++;
    for (const r of marca.reglas.claimsRiesgo) {
      if (r.re.test(texto)) hallazgos.push({ contenido: i + 1, tipo: c.tipo, motivo: r.motivo, leve: !!r.leve });
    }
  }
  const nCont = (campana.contenidos || []).length || 1;
  const graves = hallazgos.filter(h => !h.leve).length;
  const leves = hallazgos.length - graves;
  const sCump = limitar(1 - 0.5 * (sinDisclosure / nCont) - 0.3 * graves - 0.1 * leves, 0, 1);

  const componentes = {
    audiencia: Math.round(sAud * 30),
    engagement: Math.round(sEng * 20),
    credibilidad: Math.round(sCred * 15),
    cumplimiento: Math.round(sCump * 15),
    valores: Math.round(cinco(q.alineacionValores) * 10),
    visual: Math.round(cinco(q.calidadVisual) * 10)
  };
  // Sentimiento negativo alto en comentarios resta directo (polémica, quejas)
  const penalSentimiento = q.sentimientoNegativo > 0.15 ? Math.round((q.sentimientoNegativo - 0.15) * 60) : 0;
  const score = limitar(Object.values(componentes).reduce((a, b) => a + b, 0) - penalSentimiento, 0, 100);

  return {
    score,
    componentes,
    penalSentimiento,
    cumplimiento: { sinDisclosure, hallazgos, temasNoAfines: noAfin }
  };
}

/* ═════════ 9. VEREDICTO ═════════
   Reglas explícitas (no una caja negra) para que el equipo pueda
   discutir el resultado: cada recomendación dice de qué número sale. */
export function veredicto(marca, r) {
  const u = marca.umbrales;
  const roi12 = r.rentabilidad.roi.doceMeses ?? -1;
  const roiDir = r.rentabilidad.roi.directo ?? -1;
  const fit = r.afinidad.score;
  const graves = r.afinidad.cumplimiento.hallazgos.filter(h => !h.leve).length;
  const recs = [];

  let decision, nivel;
  if (graves > 0) {
    decision = 'Pausar hasta corregir el contenido';
    nivel = 'rojo';
    recs.push(`Hay ${graves} promesa(s) médica(s) de riesgo en el contenido. En una clínica esto pesa más que cualquier ROI: pide editar/archivar y aprueba guiones antes de publicar.`);
  } else if (roi12 >= u.roiMinimo && fit >= u.fitMinimo) {
    decision = roiDir >= 0 ? 'Renovar y escalar' : 'Renovar (rentable por recompra)';
    nivel = 'verde';
  } else if (roi12 >= 0 && fit >= u.fitMinimo) {
    decision = 'Renovar con ajustes';
    nivel = 'amarillo';
    recs.push(`Recupera la inversión pero no llega al ${Math.round(u.roiMinimo * 100)}% objetivo. Renegocia el fee a RD$${fmt(r.equilibrio.feeMaximoRecomendado)} o pásalo a modelo híbrido (fee menor + comisión por paciente).`);
  } else if (roi12 >= u.roiMinimo && fit < u.fitMinimo) {
    decision = 'Rentable pero poco afín: usar solo para promociones';
    nivel = 'amarillo';
    recs.push(`Trae pacientes, pero su afinidad (${fit}/100) está bajo el mínimo (${u.fitMinimo}). Úsalo para ofertas puntuales, no como cara de la marca.`);
  } else {
    decision = 'No renovar en estas condiciones';
    nivel = 'rojo';
  }

  // Comparación contra la alternativa real: pauta
  const cpa = r.rentabilidad.cpaPacienteNueva;
  if (cpa != null && cpa > r.rentabilidad.cpaPauta * 1.3)
    recs.push(`Cada paciente nueva costó RD$${fmt(cpa)} vs RD$${fmt(r.rentabilidad.cpaPauta)} en pauta: ese dinero rinde más en Meta Ads.`);
  if (cpa != null && cpa < r.rentabilidad.cpaPauta * 0.8)
    recs.push(`Pacientes más baratas que por pauta (RD$${fmt(cpa)} vs RD$${fmt(r.rentabilidad.cpaPauta)}): prioriza a este perfil.`);
  if (r.embudo.nuevasAsistidas === 0)
    recs.push('Ninguna paciente nueva atribuida. Antes de juzgar al influencer, confirma que el código/enlace se registró en cada cita.');

  if (r.embudo.cuello) recs.push(`Cuello de botella en "${r.embudo.cuello.de} → ${r.embudo.cuello.a}" (${Math.round(r.embudo.cuello.indice * 100)}% de lo normal). ${r.embudo.cuello.diagnostico}`);

  // Formato ganador
  const porTipo = {};
  for (const c of r.engagement.porContenido) {
    porTipo[c.tipo] ??= { clics: 0, alcance: 0 };
    porTipo[c.tipo].clics += c.clics;
    porTipo[c.tipo].alcance += c.alcance;
  }
  const tipos = Object.entries(porTipo).map(([t, v]) => [t, div(v.clics, v.alcance) ?? 0]).sort((a, b) => b[1] - a[1]);
  if (tipos.length > 1 && tipos[0][1] > 0)
    recs.push(`El formato que más mueve a la acción es "${tipos[0][0]}" (CTR ${pct(tipos[0][1], 2)}). Pide más de ese en la próxima negociación.`);

  if (r.rentabilidad.descuentoRegalado > r.costo.total * 0.5)
    recs.push(`El descuento del código regaló RD$${fmt(r.rentabilidad.descuentoRegalado)} (más de la mitad del costo de la campaña). Prueba un regalo de valor (ej. mascarilla) en vez de % de descuento.`);
  if (r.engagement.frecuencia != null && r.engagement.frecuencia < 1.2 && r.engagement.porContenido.length <= 2)
    recs.push('Frecuencia muy baja: con 1-2 piezas la audiencia lo ve una vez y lo olvida. En salud la decisión toma tiempo; mejor 3-4 piezas en 3 semanas.');
  if ((r.engagement.intencion ?? 0) > 0.15 && (r.embudo.pasos.find(p => p.paso === 'leadACita')?.indice ?? 1) < 0.8)
    recs.push('Mucha gente pregunta precio en comentarios pero pocos agendan: responde cada comentario con DM y el enlace de reserva en menos de 1 hora.');
  if (r.audiencia.avisos.length) recs.push(...r.audiencia.avisos);
  if (r.afinidad.cumplimiento.sinDisclosure)
    recs.push(`${r.afinidad.cumplimiento.sinDisclosure} pieza(s) sin aclarar que es publicidad. Exígelo en el contrato: protege a la clínica ante Pro Consumidor.`);

  return { decision, nivel, recomendaciones: recs };
}

/* ═════════ ORQUESTADOR: análisis post-campaña ═════════ */
export function analizarCampana(marca, campana) {
  validar(marca, campana);
  const costo = costoReal(marca, campana);
  const audiencia = calidadAudiencia(marca, campana.influencer);
  const eng = engagement(marca, campana);
  const medios = valorMedios(marca, costo, eng, audiencia);
  const emb = embudo(marca, campana, eng);
  const rent = rentabilidad(marca, campana, costo, emb);
  const eq = equilibrio(marca, campana, costo, rent, emb);
  const fit = afinidad(marca, campana, audiencia, eng);
  const r = {
    marca: marca.nombre,
    influencer: campana.influencer.usuario,
    periodo: campana.periodo,
    costo, audiencia, engagement: eng, medios, embudo: emb, rentabilidad: rent, equilibrio: eq, afinidad: fit
  };
  r.veredicto = veredicto(marca, r);
  return r;
}

/* ═════════ PROYECCIÓN: antes de contratar ═════════
   Con solo lo que el influencer manda en su media kit (seguidores,
   Insights de audiencia, ER histórico) y la propuesta de contenidos,
   estima qué va a pasar en 3 escenarios y cuánto es lo máximo que
   tiene sentido pagar.

   El embudo se arma con el embudo sano de la marca, ajustado por la
   calidad del influencer: si su ER histórico es el doble de lo normal
   para su tier, se asume que también convierte algo mejor (pero no el
   doble: el ajuste es la raíz cuadrada, para no sobreestimar). */
export function proyectar(marca, propuesta) {
  const inf = propuesta.influencer;
  const b = marca.benchmarks;
  const aud = calidadAudiencia(marca, inf);
  const tier = tierDe(inf.seguidores);
  const ajusteCalidad = inf.erHistorico ? limitar(Math.sqrt(inf.erHistorico / b.erPorTier[tier]), 0.5, 1.6) : 1;

  // Alcance esperado sumando cada pieza según su formato
  const alcance = (propuesta.contenidos || []).reduce(
    (t, c) => t + num(inf.seguidores) * (b.alcancePorFormato[c.tipo] ?? 0.15) * (num(c.cantidad) || 1), 0);

  const e = b.embudo;
  // Embudo hasta el lead escala con calidad; de lead a cita depende de la clínica (no del influencer)
  // El embudo sano se midió con una audiencia "típica" (relevanciaReferencia).
  // Un influencer con audiencia más local/afín convierte proporcionalmente más.
  const ajusteAudiencia = limitar(aud.relevancia / (b.relevanciaReferencia || 0.35), 0.3, 2);
  const leadsBase = alcance * e.alcanceAVisita * e.visitaAClic * e.clicALead * ajusteCalidad * ajusteAudiencia;
  const prom = servicioPromedio(marca);
  const desc = num(propuesta.descuentoCodigo);
  const contribPrimera = contribucionVisita(prom, desc).contribucion;
  const contribFutura = Math.max(0, prom.visitas12m - 1) * contribucionVisita(prom, 0).contribucion * marca.economia.confianzaLTV;

  const costoNoFee = num(propuesta.produccion) + num(propuesta.gestion) + num(propuesta.boostPagado) +
    suma(propuesta.cortesias || [], x => { const s = servicioDe(marca, x.servicioId); return s.ticket * (1 - s.margen) * (num(x.cantidad) || 1); });
  const fee = num(propuesta.fee);

  const escenarios = {};
  for (const [nombre, mult] of [['conservador', 0.5], ['esperado', 1], ['optimista', 1.6]]) {
    const leads = leadsBase * mult;
    const pacientes = leads * e.leadACita * marca.economia.tasaAsistencia;
    const comision = num(propuesta.comisionPorCita) * pacientes;
    const costo = fee + costoNoFee + comision;
    const contrib = pacientes * (contribPrimera + contribFutura);
    escenarios[nombre] = {
      alcance: Math.round(alcance * mult),
      leads: redondear(leads, 1),
      pacientesNuevas: redondear(pacientes, 1),
      costo: Math.round(costo),
      contribucion12m: Math.round(contrib),
      roi12m: redondear(div(contrib - costo, costo), 2),
      cpa: redondear(div(costo, pacientes), 0)
    };
  }

  // Fee máximo: el que deja el escenario ESPERADO justo en el ROI objetivo,
  // y el "fee seguro": el que no pierde dinero ni en el conservador.
  const fMax = esc => {
    const p = escenarios[esc].pacientesNuevas;
    const contrib = p * (contribPrimera + contribFutura);
    return Math.max(0, Math.round(contrib / (1 + marca.umbrales.roiMinimo) - costoNoFee - num(propuesta.comisionPorCita) * p));
  };
  const feeSeguro = Math.max(0, Math.round(escenarios.conservador.pacientesNuevas * (contribPrimera + contribFutura) - costoNoFee - num(propuesta.comisionPorCita) * escenarios.conservador.pacientesNuevas));

  return {
    influencer: inf.usuario,
    tier,
    audiencia: aud,
    ajusteCalidad: redondear(ajusteCalidad, 2),
    ajusteAudiencia: redondear(ajusteAudiencia, 2),
    escenarios,
    feePropuesto: fee,
    feeMaximoRecomendado: fMax('esperado'),
    feeSeguro,
    decision: fee <= feeSeguro ? 'Aceptar: no pierde dinero ni en el peor caso'
      : fee <= fMax('esperado') ? 'Aceptable: rentable si el resultado es normal'
      : 'Negociar a la baja o proponer modelo por comisión',
    supuestos: 'Proyección con embudo de referencia de la marca. Úsala para negociar, no como promesa; después mide con analizarCampana().'
  };
}

/* ═════════ validación ═════════
   Falla temprano y en español, en vez de dar un ROI absurdo. */
function validar(marca, campana) {
  const err = [];
  if (!marca?.servicios?.length) err.push('El perfil de marca no tiene servicios.');
  if (!campana?.influencer?.usuario) err.push('Falta influencer.usuario.');
  if (!num(campana?.influencer?.seguidores)) err.push('Falta influencer.seguidores.');
  if (!(campana?.contenidos || []).length) err.push('No hay contenidos publicados para medir.');
  for (const [i, c] of (campana?.contenidos || []).entries()) {
    if (!num(c.alcance)) err.push(`Contenido ${i + 1}: falta alcance (Insights → Cuentas alcanzadas).`);
    if (num(c.likes) > num(c.alcance) * 1.2) err.push(`Contenido ${i + 1}: más likes que alcance — revisa el dato.`);
  }
  for (const c of campana?.conversiones?.citas || [])
    if (!['Asistida', 'Agendada', 'Cancelada', 'No asistió'].includes(c.estado))
      err.push(`Cita con estado desconocido "${c.estado}" (usa Asistida / Agendada / Cancelada / No asistió).`);
  if (err.length) throw new Error('Datos incompletos:\n  · ' + err.join('\n  · '));
}

/* ═════════ REPORTE EN TEXTO ═════════
   Para pegar en un correo, en Slack o leer en la terminal. */
const fmt = n => (n == null ? '—' : Math.round(n).toLocaleString('es-DO'));
const pct = (n, d = 1) => (n == null ? '—' : (n * 100).toFixed(d) + '%');
const x = n => (n == null ? '—' : n.toFixed(2) + 'x');

export function reporteTexto(r) {
  const R = r.rentabilidad, E = r.engagement, A = r.audiencia, M = r.medios, Q = r.equilibrio, F = r.afinidad;
  const L = [];
  const h = t => L.push('', `── ${t} ${'─'.repeat(Math.max(0, 58 - t.length))}`);
  const icono = { verde: '🟢', amarillo: '🟡', rojo: '🔴' }[r.veredicto.nivel];

  L.push(`RENTABILIDAD DE INFLUENCER · ${r.marca}`);
  L.push(`${r.influencer}  ·  ${r.periodo?.inicio ?? ''} → ${r.periodo?.fin ?? ''}  ·  tier ${E.tier}`);
  L.push('', `${icono} ${r.veredicto.decision.toUpperCase()}`);
  L.push(`ROI 12 meses ${pct(R.roi.doceMeses, 0)} · ROI directo ${pct(R.roi.directo, 0)} · Afinidad ${F.score}/100 · ${r.embudo.nuevasAsistidas} pacientes nuevas`);

  h('1. COSTO REAL');
  const P = r.costo.partidas;
  L.push(`Fee RD$${fmt(P.fee)} · Cortesías (a costo) RD$${fmt(P.cortesiasACosto)} · Producción RD$${fmt(P.produccion)}`);
  L.push(`Boost RD$${fmt(P.boostPagado)} · Gestión RD$${fmt(P.gestion)} · Comisiones RD$${fmt(P.comisiones)}`);
  L.push(`TOTAL RD$${fmt(r.costo.total)}  (el influencer percibe RD$${fmt(r.costo.valorPercibidoCortesias)} en tratamientos)`);

  h('2. AUDIENCIA');
  L.push(`Relevancia ${pct(A.relevancia)} = geo ${pct(A.geo, 0)} × género ${pct(A.genero, 0)} × edad ${pct(A.edad, 0)} × reales ${pct(1 - A.seguidoresSospechosos, 0)}`);
  L.push(`Seguidores útiles para la clínica: ${fmt(A.seguidoresUtiles)}`);

  h('3. ENGAGEMENT');
  L.push(`ER por alcance ${pct(E.erAlcance, 2)} vs ${pct(E.erEsperado, 1)} normal en ${E.tier} → ${x(E.indiceVsTier)}`);
  L.push(`Guardados ${pct(E.tasaGuardado, 2)} · Compartidos ${pct(E.tasaCompartido, 2)} · Profundidad ${E.profundidad ?? '—'} · Intención de compra ${pct(E.intencion, 0)} de los comentarios`);
  L.push(`Retención de video ${pct(E.retencionVideo, 0)} · Frecuencia ${E.frecuencia ?? '—'}`);

  h('4. VALOR DE MEDIOS');
  L.push(`Alcance útil ${fmt(M.alcanceUtil)} · Equivale a RD$${fmt(M.emv)} en pauta`);
  const ef = M.eficienciaVsPauta;
  L.push(`CPM efectivo RD$${fmt(M.cpmEfectivo)} vs RD$${fmt(M.cpmPauta)} en Meta → ` + (ef == null ? '—'
    : ef >= 1 ? `${x(ef)} más impresiones útiles por peso que la pauta`
    : `la pauta da ${x(1 / ef)} más impresiones por peso (normal: al influencer se le paga por convertir, no por alcance)`));

  h('5. EMBUDO');
  const et = r.embudo.etapas;
  L.push(`${fmt(et.alcance)} alcance → ${fmt(et.visitas)} perfil → ${fmt(et.clics)} clics → ${fmt(et.leads)} leads → ${fmt(et.citas)} citas → ${fmt(et.asistidas)} asistidas`);
  for (const p of r.embudo.pasos)
    L.push(`  ${p.de.padEnd(9)}→ ${p.a.padEnd(10)} ${pct(p.real, 2).padStart(7)}  (sano ${pct(p.sano, 1)})  ${p.indice == null ? '' : p.indice >= 1 ? '✓' : p.indice >= 0.9 ? '≈ en rango' : '▼ ' + Math.round(p.indice * 100) + '%'}`);
  if (r.embudo.pendientes) L.push(`  + ${r.embudo.pendientes} citas agendadas aún por ocurrir`);

  h('6. RENTABILIDAD');
  L.push(`Ingresos directos RD$${fmt(R.ingresosDirectos)} (ROAS ${x(R.roas)}) · Contribución RD$${fmt(R.contribucionDirecta)}`);
  L.push(`+ Pendientes RD$${fmt(R.contribucionPendiente)} · + Rebote ${R.citasRebote} citas RD$${fmt(R.contribucionRebote)} · + Recompra 12m RD$${fmt(R.ltvFuturo)}`);
  L.push(`ROI  directo ${pct(R.roi.directo, 0)}  ·  con rebote ${pct(R.roi.conRebote, 0)}  ·  12 meses ${pct(R.roi.doceMeses, 0)}`);
  L.push(`CPA paciente nueva RD$${fmt(R.cpaPacienteNueva)} (pauta RD$${fmt(R.cpaPauta)}) · CPL RD$${fmt(R.cpl)} (pauta RD$${fmt(R.cplPauta)})`);
  for (const [s, v] of Object.entries(R.porServicio))
    L.push(`  ${s}: ${v.citas} cita(s) · RD$${fmt(v.ingresos)} cobrado · RD$${fmt(v.contribucion)} contribución`);

  h('7. EQUILIBRIO');
  L.push(`Para no perder: ${Q.pacientesParaNoPerder.soloPrimeraVisita} pacientes (solo 1ª visita) o ${Q.pacientesParaNoPerder.conLTV} (con recompra). Llegaron ${Q.pacientesLogradas}.`);
  L.push(`Fee máximo para ROI objetivo: RD$${fmt(Q.feeMaximoRecomendado)} (se pagó RD$${fmt(Q.feePagado)})`);

  h('8. AFINIDAD DE MARCA');
  const c = F.componentes;
  L.push(`${F.score}/100 = audiencia ${c.audiencia}/30 · engagement ${c.engagement}/20 · credibilidad ${c.credibilidad}/15 · cumplimiento ${c.cumplimiento}/15 · valores ${c.valores}/10 · visual ${c.visual}/10${F.penalSentimiento ? ` · −${F.penalSentimiento} sentimiento` : ''}`);
  for (const hz of F.cumplimiento.hallazgos) L.push(`  ${hz.leve ? '⚠' : '✖'} Pieza ${hz.contenido} (${hz.tipo}): ${hz.motivo}`);

  h('9. QUÉ HACER');
  r.veredicto.recomendaciones.forEach((t, i) => L.push(`${i + 1}. ${t}`));
  return L.join('\n');
}

export function reporteProyeccionTexto(p) {
  const L = [`PROYECCIÓN · ${p.influencer} (tier ${p.tier}, calidad ${p.ajusteCalidad}x, relevancia ${pct(p.audiencia.relevancia)})`, ''];
  L.push('Escenario      Alcance   Leads  Pacientes      Costo   ROI 12m     CPA');
  for (const [n, e] of Object.entries(p.escenarios))
    L.push(`${n.padEnd(12)} ${fmt(e.alcance).padStart(9)} ${String(e.leads).padStart(7)} ${String(e.pacientesNuevas).padStart(10)} ${('RD$' + fmt(e.costo)).padStart(10)} ${pct(e.roi12m, 0).padStart(9)} ${('RD$' + fmt(e.cpa)).padStart(8)}`);
  L.push('', `Fee propuesto RD$${fmt(p.feePropuesto)} · Fee máximo RD$${fmt(p.feeMaximoRecomendado)} · Fee seguro RD$${fmt(p.feeSeguro)}`);
  L.push(`→ ${p.decision}`);
  p.audiencia.avisos.forEach(a => L.push(`⚠ ${a}`));
  L.push('', p.supuestos);
  return L.join('\n');
}
