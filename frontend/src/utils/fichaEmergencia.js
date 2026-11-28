// Datos y textos de la ficha de emergencia (EmergencyScreen). Es la pantalla que puede leer un médico, un paramédico
// o un vecino con la persona descompensada: claridad antes que encanto.
import { formatearTelefono } from './displayFormat';
import { plural } from './formato';

// Listas cerradas — las alergias frecuentes son las mismas que normaliza el backend (familiaController.js).
export const GRUPOS_SANGUINEOS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const ALERGIAS_FRECUENTES = [
  'Penicilina', 'AINEs', 'Maní', 'Frutos secos', 'Mariscos', 'Lácteos',
  'Huevo', 'Gluten', 'Polen', 'Ácaros', 'Látex', 'Picadura de abeja',
];
export const CONDICIONES_FRECUENTES = ['Diabetes', 'Hipertensión', 'Epilepsia', 'Asma', 'Insuficiencia cardíaca', 'EPOC', 'Hipotiroidismo', 'Enfermedad renal'];
export const DISPOSITIVOS_FRECUENTES = ['Marcapasos', 'Prótesis', 'Audífono', 'Stent', 'Válvula cardíaca', 'Bomba de insulina'];

// Grupos de alergias, en el orden en que los necesita el equipo médico: medicamentos primero.
const sinTildes = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const GRUPOS = [
  { clave: 'medicamentos', titulo: 'Medicamentos', palabras: ['penicilina', 'aines', 'ibuprofeno', 'aspirina', 'amoxicilina', 'sulfa', 'diclofenac', 'dipirona', 'cefalosporina', 'anestesia', 'contraste', 'codeina', 'morfina', 'insulina'] },
  { clave: 'alimentos', titulo: 'Alimentos', palabras: ['mani', 'frutos secos', 'nuez', 'almendra', 'mariscos', 'pescado', 'lacteos', 'leche', 'huevo', 'gluten', 'trigo', 'soja', 'kiwi', 'frutilla', 'tomate', 'chocolate'] },
  { clave: 'ambientales', titulo: 'Ambientales', palabras: ['polen', 'acaros', 'picadura', 'abeja', 'avispa', 'latex', 'pelo de', 'gato', 'perro', 'humedad', 'hongos', 'polvo'] },
];

export function listaDe(texto) {
  return (texto || '').split(',').map((a) => a.trim()).filter(Boolean);
}

// [{ titulo, items: [{ nombre, grave }] }] sin grupos vacíos. Dentro de cada grupo, las graves primero.
export function agruparAlergias(alergias, graves) {
  const graveSet = new Set(listaDe(graves).map(sinTildes));
  const grupos = GRUPOS.map((g) => ({ ...g, items: [] }));
  const otras = { clave: 'otras', titulo: 'Otras', items: [] };
  listaDe(alergias).forEach((nombre) => {
    const n = sinTildes(nombre);
    const g = grupos.find((x) => x.palabras.some((p) => n.includes(p))) || otras;
    g.items.push({ nombre, grave: graveSet.has(n) });
  });
  return [...grupos, otras]
    .filter((g) => g.items.length)
    .map((g) => ({ ...g, items: g.items.sort((a, b) => Number(b.grave) - Number(a.grave)) }));
}

// «28/11/2026», con el formato de Argentina.
const formatoDMA = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
export function fechaDMA(fecha) {
  return formatoDMA.format(fecha instanceof Date ? fecha : new Date(fecha));
}

// Texto plano de la ficha, para WhatsApp o para copiar.
export function textoDeFicha({ nombre, edad, integrante, toma, contactos, peso }) {
  const i = integrante || {};
  const l = [`FICHA DE EMERGENCIA — ${nombre}${edad !== null && edad !== undefined ? ` (${plural(edad, 'año')})` : ''}`, ''];
  const grupos = agruparAlergias(i.alergias, i.alergias_graves);
  if (grupos.length) {
    l.push('ALERGIAS:');
    grupos.forEach((g) => l.push(`- ${g.titulo}: ${g.items.map((a) => (a.grave ? `${a.nombre.toUpperCase()} (GRAVE)` : a.nombre)).join(', ')}`));
  } else l.push('Alergias: sin cargar');
  l.push(`Grupo sanguíneo: ${i.tipo_sangre || 'sin cargar'}`);
  if (i.condiciones) l.push(`Condiciones: ${i.condiciones}`);
  if (i.dispositivos) l.push(`Dispositivos: ${i.dispositivos}`);
  if (toma?.length) l.push(`Toma actualmente: ${toma.map((t) => [t.nombre, t.detalle].filter(Boolean).join(' · ')).join('; ')}`);
  if (peso) l.push(`Peso aproximado: ${peso} kg`);
  if (i.donante !== null && i.donante !== undefined) l.push(`Donante de órganos: ${i.donante ? 'sí' : 'no'}`);
  if (i.notas_emergencia) l.push(`Para tener en cuenta: ${i.notas_emergencia}`);
  if (i.obra_social) l.push(`Obra social: ${i.obra_social}${i.numero_afiliado ? ` · afiliado ${i.numero_afiliado}` : ''}`);
  if (i.medico_cabecera) l.push(`Médico de cabecera: ${i.medico_cabecera}${i.medico_telefono ? ` · ${formatearTelefono(i.medico_telefono)}` : ''}`);
  if (contactos?.length) {
    l.push('', 'A QUIÉN LLAMAR:');
    contactos.forEach((c, n) => l.push(`${n + 1}. ${c.nombre}${c.relacion ? ` (${c.relacion})` : ''}: ${formatearTelefono(c.telefono)}`));
  }
  l.push('', `DOMUS+ · ${i.ficha_actualizada_en ? `actualizada el ${fechaDMA(i.ficha_actualizada_en)}` : `copiada el ${fechaDMA(new Date())}`}`);
  return l.join('\n');
}

// Tarjeta tamaño billetera (85 × 54 mm, como una tarjeta de crédito) para imprimir o guardar como PDF desde el
// navegador. Sólo lo crítico, en negro sobre blanco.
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function htmlTarjeta({ nombre, edad, integrante, toma, contactos }) {
  const i = integrante || {};
  const alergias = agruparAlergias(i.alergias, i.alergias_graves).flatMap((g) => g.items);
  const principal = contactos?.[0];
  const fila = (etiqueta, valor) => (valor ? `<div class="f"><b>${esc(etiqueta)}</b> ${valor}</div>` : '');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Ficha de emergencia — ${esc(nombre)}</title>
<style>
@page { size: 85mm 54mm; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; }
.t { width: 85mm; height: 54mm; padding: 3mm 3.5mm; border: 0.4mm solid #000; border-radius: 3mm; overflow: hidden; }
h1 { font-size: 9pt; margin: 0 0 1mm; display: flex; justify-content: space-between; }
h1 span { font-size: 6pt; font-weight: normal; }
.f { font-size: 6.6pt; line-height: 1.25; margin-bottom: 0.6mm; }
.g { border: 0.4mm solid #000; padding: 0 1mm; font-weight: bold; }
.p { margin-top: 1mm; border-top: 0.3mm solid #000; padding-top: 1mm; font-size: 7.5pt; font-weight: bold; }
@media screen { body { padding: 10mm; background: #eee; } .t { background: #fff; } }
.barra { margin: 0 0 6mm; display: flex; gap: 12px; align-items: center; font-size: 15px; }
.barra button { font: 600 16px Arial, sans-serif; padding: 12px 20px; min-height: 48px; border-radius: 10px; border: 0; background: #A6291B; color: #fff; cursor: pointer; }
.barra button:focus-visible { outline: 3px solid #1A1411; outline-offset: 2px; }
@media print { .barra { display: none; } }
</style></head><body>
<div class="barra"><button type="button" onclick="window.print()">Imprimir o guardar como PDF</button><span>Tamaño tarjeta (85 × 54 mm), para la billetera.</span></div>
<div class="t">
<h1>${esc(nombre)}${edad !== null && edad !== undefined ? `, ${edad} años` : ''} <span>FICHA DE EMERGENCIA</span></h1>
${fila('ALERGIAS:', alergias.length ? alergias.map((a) => (a.grave ? `<span class="g">⚠ ${esc(a.nombre)} (GRAVE)</span>` : esc(a.nombre))).join(', ') : 'sin cargar')}
${fila('Sangre:', esc(i.tipo_sangre || 'sin cargar'))}
${fila('Condiciones:', esc(i.condiciones))}
${fila('Dispositivos:', esc(i.dispositivos))}
${fila('Toma:', esc((toma || []).map((t) => t.nombre).join(', ')))}
${fila('Obra social:', i.obra_social ? esc(`${i.obra_social}${i.numero_afiliado ? ` · ${i.numero_afiliado}` : ''}`) : '')}
${principal ? `<div class="p">Llamar a ${esc(principal.nombre)}${principal.relacion ? ` (${esc(principal.relacion)})` : ''}: ${esc(formatearTelefono(principal.telefono))}</div>` : ''}
</div></body></html>`;
}
