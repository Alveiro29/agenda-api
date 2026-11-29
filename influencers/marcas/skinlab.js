/* ─────────────────────────────────────────────────────────────
   PERFIL DE MARCA · Dra Katherin Almonte Skin Lab

   Este archivo es lo que hace que el motor (../rentabilidad.js) mida
   un influencer "con los ojos" de ESTA marca. El motor no sabe nada de
   dermatología: todo lo que hace que un número sea bueno o malo para
   Skin Lab vive aquí.

   Para otra marca: copia este archivo, cámbiale los valores y pásalo
   al motor. No hay que tocar el motor.

   ⚠️  Los precios, márgenes y tasas de abajo son PUNTOS DE PARTIDA
   razonables para una clínica dermatológica en Santo Domingo, no los
   números reales de la clínica. Antes de usar el reporte para decidir
   cuánto pagar, reemplaza lo marcado con  // AJUSTAR  por los datos
   reales (lista de precios, costo de insumos, % de asistencia del panel).
   ───────────────────────────────────────────────────────────── */

export default {
  id: 'skinlab',
  nombre: 'Dra Katherin Almonte Skin Lab',
  moneda: 'DOP',
  categoria: 'salud-estetica',

  /* ── 1. A QUIÉN LE QUEREMOS HABLAR ────────────────────────────
     Cada valor es un PESO de relevancia de 0 a 1: cuánto vale para la
     clínica una persona de ese segmento que ve el contenido.
       1   = paciente ideal
       0.5 = puede venir, pero es menos probable
       0   = no sirve (no puede venir o no es cliente)
     El motor cruza esto con la audiencia real del influencer
     (lo que muestra Instagram Insights) para sacar el % de su audiencia
     que de verdad le sirve a la marca. */
  audienciaObjetivo: {
    // Una clínica física: lo que importa es que pueda llegar a Gazcue o a SDN.
    ciudades: {
      'Santo Domingo': 1,          // Distrito Nacional, donde está Gazcue
      'Santo Domingo Norte': 1,    // segunda sucursal
      'Santo Domingo Este': 0.8,   // llega, pero cruza la ciudad
      'Santo Domingo Oeste': 0.7,
      'San Cristóbal': 0.4,
      'Santiago': 0.25,            // viene por un procedimiento grande, no por una limpieza
      'Punta Cana': 0.15,
      otras: 0.1                   // resto del país
    },
    // Si el influencer solo comparte países (no ciudades), se usa esto.
    paises: { DO: 1, US: 0.08, otros: 0.02 }, // diáspora: viene de vacaciones, poco
    genero: { mujer: 1, hombre: 0.35 },       // los hombres sí consultan (acné, manchas), menos
    edades: {
      '13-17': 0,    // menores: no es público para procedimientos estéticos
      '18-24': 0.55, // acné, limpiezas; ticket bajo
      '25-34': 1,    // núcleo: prevención, peelings, primeros inyectables
      '35-44': 1,    // núcleo: mayor ticket (toxina, rellenos, bioestimuladores)
      '45-54': 0.85,
      '55-64': 0.6,
      '65+': 0.35
    }
  },

  /* ── 2. LO QUE VENDE LA CLÍNICA ───────────────────────────────
     ticket  = precio de lista de UNA visita (RD$)            // AJUSTAR
     margen  = % del precio que queda después del costo directo
               (insumos, producto inyectado, comisión de la cabina).
               NO incluye alquiler ni sueldos fijos: esos se pagan
               igual haya influencer o no.                     // AJUSTAR
     mezcla  = de cada 100 citas que trae un influencer, cuántas
               son de este servicio (se usa para proyectar y para
               valorar citas de las que no se sabe el servicio).
     visitas12m = cuántas veces vuelve en un año una paciente que
               empezó con este servicio (sesiones del paquete +
               mantenimiento). Es lo que convierte una limpieza de
               RD$3,500 en una paciente de RD$15,000.        // AJUSTAR */
  servicios: [
    { id: 'consulta',    nombre: 'Consulta dermatológica',      ticket: 2500,  margen: 0.85, mezcla: 0.25, visitas12m: 2.2 },
    { id: 'limpieza',    nombre: 'Limpieza facial profunda',    ticket: 3500,  margen: 0.70, mezcla: 0.30, visitas12m: 3.5 },
    { id: 'peeling',     nombre: 'Peeling químico',             ticket: 5000,  margen: 0.65, mezcla: 0.15, visitas12m: 3.0 },
    { id: 'hydrafacial', nombre: 'Hydrafacial',                 ticket: 6500,  margen: 0.60, mezcla: 0.12, visitas12m: 2.5 },
    { id: 'toxina',      nombre: 'Toxina botulínica',           ticket: 18000, margen: 0.55, mezcla: 0.10, visitas12m: 2.0 },
    { id: 'relleno',     nombre: 'Relleno de ácido hialurónico', ticket: 22000, margen: 0.50, mezcla: 0.08, visitas12m: 1.3 }
  ],

  /* ── 3. CÓMO SE COMPORTA LA PACIENTE ───────────────────────── */
  economia: {
    // De cada 100 citas agendadas por un influencer, cuántas llegan.
    // Se saca del panel: citas 'Asistida' / (todas menos 'Cancelada').   // AJUSTAR
    tasaAsistencia: 0.78,
    // Cuánto del LTV futuro creemos de verdad. Las pacientes que llegan por
    // descuento de influencer vuelven MENOS que las que llegan por referido;
    // 0.6 = "cuento solo el 60% de las visitas futuras que haría una paciente normal".
    confianzaLTV: 0.6,
    // Citas que llegan "de rebote" (vieron al influencer pero no usaron el código)
    // y que estamos dispuestos a atribuirle. 0.35 = conservador.
    factorHalo: 0.35
  },

  /* ── 4. CONTRA QUÉ COMPARAMOS ─────────────────────────────────
     El influencer compite contra la otra forma de conseguir pacientes:
     pautar en Meta. Si con el mismo dinero la pauta trae más, el
     influencer no es rentable aunque su ROI sea positivo. */
  benchmarks: {
    cpm: 220,           // RD$ por 1,000 impresiones en Meta, audiencia mujeres 25-44 SD   // AJUSTAR con el Ads Manager
    cpl: 450,           // RD$ por conversación de WhatsApp en pauta de la clínica       // AJUSTAR
    cpaPacienteNueva: 2200, // RD$ por paciente nueva que llega a la cita vía pauta    // AJUSTAR

    // Engagement esperado POR ALCANCE (no por seguidores) en Instagram,
    // por tamaño de cuenta. Referencias de mercado; si tienes histórico
    // de influencers que ya trabajaron con la clínica, usa ese.
    erPorTier: { nano: 0.065, micro: 0.045, mid: 0.032, macro: 0.024, mega: 0.016 },

    // Embudo "sano" para una clínica estética (de una etapa a la siguiente).
    embudo: {
      alcanceAVisita: 0.025, // de quien ve el contenido, cuántos entran al perfil
      visitaAClic: 0.12,     // de quien entra al perfil, cuántos tocan el enlace/WhatsApp
      clicALead: 0.35,       // de quien toca, cuántos escriben de verdad
      leadACita: 0.30,       // de quien escribe, cuántos agendan
      citaAAsistida: 0.78    // = tasaAsistencia
    },

    // Relevancia de audiencia con la que se midió el embudo sano de arriba
    // (un influencer local "típico"). Solo se usa para proyectar.
    relevanciaReferencia: 0.35,

    // Qué % de sus seguidores suele alcanzar cada formato (para proyectar).
    alcancePorFormato: { reel: 0.35, post: 0.18, story: 0.10, tiktok: 0.45, live: 0.04 }
  },

  /* ── 5. CUÁNTO VALE CADA INTERACCIÓN ──────────────────────────
     En salud/estética un "like" casi no dice nada. Un GUARDADO dice
     "esto lo voy a querer hacer", un COMPARTIDO dice "mira esto, amiga"
     (el referido es el canal #1 de una clínica), y un comentario
     preguntando precio es casi un lead. */
  pesosEngagement: {
    like: 1,
    comentario: 3,
    comentarioIntencion: 8, // "¿precio?", "¿dónde queda?", "quiero cita"
    guardado: 6,
    compartido: 7,
    respuestaStory: 5,
    visitaPerfil: 2,
    clicEnlace: 10
  },

  /* ── 6. REGLAS DE LA MARCA ────────────────────────────────────
     Una clínica médica no puede prometer lo que una marca de ropa sí.
     Un influencer que dice "te quita las manchas para siempre" puede
     traer citas Y una queja ante Pro Consumidor o un problema de
     reputación para la Dra. Por eso el cumplimiento pesa en el score. */
  reglas: {
    exigeDisclosure: true, // debe decir #publicidad / #colaboración / "alianza con"
    disclosure: /#?(publi(cidad)?|ad|colab(oraci[oó]n)?|alianza|patrocinad[oa]|en colaboraci[oó]n)/i,
    claimsRiesgo: [
      { re: /garantiza|100\s?%|resultado(s)? asegurado/i, motivo: 'promete resultados garantizados' },
      { re: /para siempre|permanente|definitiv/i, motivo: 'promete resultados permanentes' },
      { re: /\bcura\b|cura(r|mos)|elimina el acn[eé]/i, motivo: 'promete curar una condición' },
      { re: /sin dolor|no duele nada|cero dolor/i, motivo: 'minimiza riesgos del procedimiento' },
      { re: /sin riesgo|cero riesgo|no tiene efectos/i, motivo: 'niega efectos secundarios' },
      { re: /antes y despu[eé]s/i, motivo: 'antes/después: requiere consentimiento y aclaración de que los resultados varían', leve: true }
    ],
    // Temas en los que la audiencia le cree a la persona (credibilidad de tema).
    temasAfines: ['skincare', 'belleza', 'maquillaje', 'bienestar', 'maternidad', 'moda', 'salud'],
    temasNoAfines: ['apuestas', 'bebidas alcohólicas', 'política', 'contenido para adultos']
  },

  /* ── 7. QUÉ CUENTA COMO "BUENO" ───────────────────────────────── */
  umbrales: {
    roiMinimo: 0.3,       // ROI a 12 meses mínimo para renovar (30% sobre lo invertido)
    fitMinimo: 60,        // score de afinidad mínimo (0-100)
    ventanaAtribucionDias: 30 // una paciente que agenda dentro de 30 días cuenta
  }
};
