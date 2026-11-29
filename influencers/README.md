# Rentabilidad de influencers

Este módulo mide si un influencer le dejó dinero a la marca, o si se lo llevó.
Está hecho a mano: no usa librerías y funciona en Node o dentro del Worker.

```
influencers/
├── rentabilidad.js        motor: las 9 capas del análisis (no sabe de ninguna marca)
├── marcas/skinlab.js      perfil de Dra Katherin Almonte Skin Lab: lo que lo adapta
├── ejemplo.js             campaña inventada para ver el reporte completo
└── rentabilidad.test.js   pruebas de las cuentas delicadas
```

```bash
cd influencers && node ejemplo.js
```

```bash
cd influencers && node --test
```

## Por qué un perfil de marca

Un mismo influencer da números distintos para cada marca. Por ejemplo, 40% de
audiencia en Santiago vale casi nada para una clínica de Gazcue y mucho para
una tienda online. Un guardado vale más que un like en estética y no tanto en
comida rápida. Todo eso vive en `marcas/<marca>.js`: audiencia objetivo,
servicios con ticket y margen, recompra, benchmarks de pauta, peso de cada
interacción y reglas de cumplimiento. **Para otra marca, copia el perfil y
cambia los valores. El motor no se toca.**

## Las 9 capas

| # | Capa | Qué responde |
|---|------|--------------|
| 1 | Costo real | Fee + cortesías **a costo** + boost + producción + gestión + comisiones |
| 2 | Audiencia | % útil = geo × género × edad × seguidores reales → "seguidores útiles" |
| 3 | Engagement | ER por **alcance** vs. lo normal para su tamaño, ER ponderado, guardados/compartidos, intención de compra en comentarios |
| 4 | Valor de medios | Cuánto costaría ese alcance útil en Meta Ads (EMV, CPM efectivo) |
| 5 | Embudo | alcance → perfil → clic → lead → cita → asistida, contra el embudo sano. Señala el cuello de botella y qué hacer |
| 6 | Rentabilidad | ROI **directo**, **con rebote** (citas extra sin código) y **a 12 meses** (recompra). ROAS, CPA y CPL contra la pauta |
| 7 | Equilibrio | Cuántas pacientes hacían falta para no perder y **fee máximo** para el ROI objetivo |
| 8 | Afinidad | Score 0-100: audiencia, engagement, credibilidad, cumplimiento (promesas médicas y disclosure), valores, estética |
| 9 | Veredicto | Renovar / ajustar / pausar / cortar, con recomendaciones que dicen de qué número salen |

También está `proyectar()`, para usar **antes** de contratar. Toma el media kit
y la propuesta, y devuelve 3 escenarios, el *fee máximo* y el *fee seguro*
(el que no pierde ni en el peor caso).

## Antes de usarlo con dinero real

Los valores de `marcas/skinlab.js` marcados `// AJUSTAR` son puntos de partida,
no los números de la clínica. Hay que cambiar: la lista de precios, el margen
por servicio (precio menos insumos), la tasa de asistencia del panel, el CPM y
el CPA reales del Ads Manager, y cuántas veces vuelve una paciente al año.

## Siguiente paso: atribución automática

Hoy las citas atribuidas se cargan a mano. El Worker ya guarda el `origen` de
cada cita en D1. Si `/api/reservar` aceptara un `ref` (por ejemplo
`drakatherinalmonte.com/reservar?ref=KATH15`) y lo guardara, la sección
`conversiones.citas` saldría sola del panel, con el estado real de cada cita.
