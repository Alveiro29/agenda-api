/* ─────────────────────────────────────────────────────────────
   EJEMPLO DE USO — datos INVENTADOS, solo para ver cómo sale el reporte.
   Correr:  node ejemplo.js   (desde la carpeta influencers/)

   Para una campaña real, copia este archivo y reemplaza:
   · influencer.audiencia  → capturas de Instagram Insights → Audiencia
                             (las pide el influencer; exígelas en el contrato)
   · contenidos            → Insights de CADA pieza, 7 días después de publicada
   · conversiones.citas    → del panel de citas: las que trajeron el código
   · baseline              → citas por semana de las 8 semanas anteriores
   ───────────────────────────────────────────────────────────── */
import skinlab from './marcas/skinlab.js';
import { analizarCampana, reporteTexto, proyectar, reporteProyeccionTexto } from './rentabilidad.js';

/* ═══ A) ANTES DE CONTRATAR: ¿cuánto le pago? ═══ */
const propuesta = {
  influencer: {
    usuario: '@ejemplo.skincare.rd',
    seguidores: 48_000,
    erHistorico: 0.052, // su ER promedio por alcance, de sus últimos 10 posts
    audiencia: {
      ciudades: { 'Santo Domingo': 0.46, 'Santo Domingo Este': 0.12, 'Santiago': 0.10, 'Santo Domingo Norte': 0.07, 'San Cristóbal': 0.04 },
      genero: { mujer: 0.83, hombre: 0.17 },
      edades: { '13-17': 0.03, '18-24': 0.24, '25-34': 0.41, '35-44': 0.21, '45-54': 0.08, '55-64': 0.03 }
    },
    seguidoresSospechosos: 0.07
  },
  contenidos: [{ tipo: 'reel', cantidad: 2 }, { tipo: 'story', cantidad: 6 }],
  fee: 35_000,
  cortesias: [{ servicioId: 'hydrafacial', cantidad: 1 }, { servicioId: 'peeling', cantidad: 1 }],
  produccion: 0,
  gestion: 3_000,
  descuentoCodigo: 0.15
};
console.log(reporteProyeccionTexto(proyectar(skinlab, propuesta)));
console.log('\n' + '═'.repeat(64) + '\n');

/* ═══ B) DESPUÉS: análisis con datos reales ═══ */
const campana = {
  influencer: { ...propuesta.influencer, temas: ['skincare', 'maternidad'] },
  periodo: { inicio: '2026-10-01', fin: '2026-10-31' },
  costos: {
    fee: 35_000,
    cortesias: propuesta.cortesias,
    produccion: 0,
    boostPagado: 5_000, // se pautó el reel 1 como "colaboración" desde la cuenta de la clínica
    gestion: 3_000,
    descuentoCodigo: 0.15,
    comisionPorCita: 0
  },
  contenidos: [
    {
      tipo: 'reel', fecha: '2026-10-03',
      alcance: 31_500, impresiones: 44_000, reproducciones: 52_000, retencionPromedio: 0.41,
      likes: 1_480, comentarios: 212, comentariosIntencion: 46, guardados: 610, compartidos: 395,
      visitasPerfil: 820, clicsEnlace: 96,
      texto: 'Mi rutina de hydrafacial con la Dra. Katherin 💗 resultados reales, cada piel es distinta. #publicidad'
    },
    {
      tipo: 'reel', fecha: '2026-10-17',
      alcance: 18_200, impresiones: 23_900, reproducciones: 27_400, retencionPromedio: 0.33,
      likes: 760, comentarios: 98, comentariosIntencion: 19, guardados: 240, compartidos: 120,
      visitasPerfil: 390, clicsEnlace: 41,
      texto: 'Antes y después de mi peeling, ¡sin dolor y la piel perfecta! Código KATH15' // ← ojo: claims
    },
    {
      tipo: 'story', fecha: '2026-10-04',
      alcance: 5_900, impresiones: 6_700, likes: 0, comentarios: 0, respuestasStory: 38,
      visitasPerfil: 140, clicsEnlace: 118, tieneDisclosure: true, texto: 'Link para reservar 👆 alianza'
    },
    {
      tipo: 'story', fecha: '2026-10-18',
      alcance: 5_100, impresiones: 5_600, likes: 0, comentarios: 0, respuestasStory: 21,
      visitasPerfil: 95, clicsEnlace: 87, tieneDisclosure: true, texto: 'Código KATH15 · alianza'
    }
  ],
  conversiones: {
    leads: 104, // chats de WhatsApp que mencionaron el código o vinieron del enlace con ?ref=
    citas: [
      ...Array(9).fill({ servicioId: 'limpieza', estado: 'Asistida', pacienteNueva: true }),
      ...Array(6).fill({ servicioId: 'hydrafacial', estado: 'Asistida', pacienteNueva: true }),
      ...Array(4).fill({ servicioId: 'peeling', estado: 'Asistida', pacienteNueva: true }),
      ...Array(3).fill({ servicioId: 'consulta', estado: 'Asistida', pacienteNueva: true }),
      { servicioId: 'toxina', estado: 'Asistida', pacienteNueva: true },
      { servicioId: 'toxina', estado: 'Asistida', pacienteNueva: false }, // ya era paciente
      ...Array(4).fill({ servicioId: 'limpieza', estado: 'No asistió' }),
      ...Array(3).fill({ servicioId: 'hydrafacial', estado: 'Agendada' }),
      ...Array(2).fill({ servicioId: 'peeling', estado: 'Cancelada' })
    ],
    // Las 8 semanas anteriores la clínica tuvo ~38 citas/semana. En las 4.4 de
    // la campaña hubo 205 asistidas en total (incluidas las del código).
    baseline: { citasPorSemana: 38, semanas: 4.4, citasObservadas: 205 }
  },
  // Calificación del equipo después de revisar su perfil (1 a 5)
  cualitativo: { credibilidadTema: 4, alineacionValores: 4, calidadVisual: 5, sentimientoNegativo: 0.04 }
};

console.log(reporteTexto(analizarCampana(skinlab, campana)));
