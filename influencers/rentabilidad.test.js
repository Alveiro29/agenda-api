/* Pruebas de las cuentas que más fácil se equivocan.  Correr: node --test */
import test from 'node:test';
import assert from 'node:assert/strict';
import skinlab from './marcas/skinlab.js';
import { analizarCampana, proyectar, tierDe, calidadAudiencia } from './rentabilidad.js';

const base = () => ({
  influencer: { usuario: '@prueba', seguidores: 20000, audiencia: { ciudades: { 'Santo Domingo': 1 }, genero: { mujer: 1 }, edades: { '25-34': 1 } } },
  periodo: { inicio: '2026-10-01', fin: '2026-10-31' },
  costos: { fee: 10000, descuentoCodigo: 0 },
  contenidos: [{ tipo: 'reel', alcance: 10000, likes: 500, comentarios: 50, guardados: 100, compartidos: 50, visitasPerfil: 250, clicsEnlace: 30, texto: '#publicidad' }],
  conversiones: { leads: 10, citas: [{ servicioId: 'limpieza', estado: 'Asistida', pacienteNueva: true }] },
  cualitativo: {}
});

test('tiers', () => {
  assert.equal(tierDe(9_999), 'nano');
  assert.equal(tierDe(10_000), 'micro');
  assert.equal(tierDe(2_000_000), 'mega');
});

test('audiencia ideal = 100% de relevancia; menores = 0', () => {
  assert.equal(calidadAudiencia(skinlab, base().influencer).relevancia, 1);
  const r = calidadAudiencia(skinlab, { audiencia: { ciudades: { 'Santo Domingo': 1 }, genero: { mujer: 1 }, edades: { '13-17': 1 } } });
  assert.equal(r.relevancia, 0);
});

test('el descuento no rebaja el costo de insumos', () => {
  const c = base(); c.costos.descuentoCodigo = 0.2;
  const r = analizarCampana(skinlab, c);
  // limpieza 3500, margen 70% → costo directo 1050; cobrado 2800 → contribución 1750
  assert.equal(r.rentabilidad.ingresosDirectos, 2800);
  assert.equal(r.rentabilidad.contribucionDirecta, 1750);
  assert.equal(r.rentabilidad.descuentoRegalado, 700);
});

test('ROI directo = (contribución − costo) / costo', () => {
  const r = analizarCampana(skinlab, base());
  assert.equal(r.rentabilidad.roi.directo, Math.round(((2450 - 10000) / 10000) * 1000) / 1000);
});

test('cortesías a costo, no a precio de lista', () => {
  const c = base(); c.costos.cortesias = [{ servicioId: 'toxina', cantidad: 1 }];
  const r = analizarCampana(skinlab, c);
  assert.equal(r.costo.partidas.cortesiasACosto, 18000 * 0.45);
  assert.equal(r.costo.valorPercibidoCortesias, 18000);
});

test('una cita agendada a futuro no baja la tasa de asistencia', () => {
  const c = base(); c.conversiones.citas.push({ servicioId: 'limpieza', estado: 'Agendada' });
  const paso = analizarCampana(skinlab, c).embudo.pasos.find(p => p.paso === 'citaAAsistida');
  assert.equal(paso.real, 1);
});

test('claims médicos de riesgo fuerzan pausa aunque el ROI sea alto', () => {
  const c = base(); c.contenidos[0].texto = '#publicidad resultados garantizados';
  c.conversiones.citas = Array(30).fill({ servicioId: 'toxina', estado: 'Asistida', pacienteNueva: true });
  const r = analizarCampana(skinlab, c);
  assert.ok(r.rentabilidad.roi.directo > 1);
  assert.equal(r.veredicto.nivel, 'rojo');
});

test('fee máximo deja la campaña justo en el ROI objetivo', () => {
  const c = base();
  c.conversiones.citas = Array(10).fill({ servicioId: 'peeling', estado: 'Asistida', pacienteNueva: true });
  const r = analizarCampana(skinlab, c);
  const costo = r.equilibrio.feeMaximoRecomendado + (r.costo.total - r.costo.partidas.fee);
  const roi = (r.rentabilidad.contribucionTotal12m - costo) / costo;
  assert.ok(Math.abs(roi - skinlab.umbrales.roiMinimo) < 0.01);
});

test('proyección: más fee → peor decisión, nunca NaN', () => {
  const p = { influencer: base().influencer, contenidos: [{ tipo: 'reel', cantidad: 2 }], fee: 0 };
  const barato = proyectar(skinlab, p);
  const caro = proyectar(skinlab, { ...p, fee: 10_000_000 });
  assert.match(barato.decision, /^Aceptar/);
  assert.match(caro.decision, /^Negociar/);
  for (const e of Object.values(caro.escenarios)) assert.ok(Number.isFinite(e.roi12m));
});

test('datos incompletos fallan con mensaje claro', () => {
  const c = base(); c.contenidos = [];
  assert.throws(() => analizarCampana(skinlab, c), /No hay contenidos/);
});
