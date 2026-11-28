// Resumen en vivo del formulario de avisos (AddReminderScreen): una oración que se arma mientras se completa, para
// leerla antes de guardar. Leer «Alan va a tomar Losartán 50 mg todos los días a las 08:00, desde hoy y sin fecha de
// fin» evita más errores de carga que revisar campos sueltos.
import { fechaCorta, plural, diasEntre } from './formato';

// «08:00» · «08:00 y 20:00» · «08:00, 14:00 y 20:00»
export function listaHorarios(horarios) {
  const hs = [...horarios].sort();
  if (hs.length <= 1) return hs[0] || '';
  return `${hs.slice(0, -1).join(', ')} y ${hs[hs.length - 1]}`;
}

// «hoy» · «mañana» · «el lunes 30/11»
export function cuandoDia(fecha, ahora = new Date()) {
  const d = diasEntre(ahora, fecha);
  if (d === 0) return 'hoy';
  if (d === 1) return 'mañana';
  return `el ${fechaCorta(fecha, ahora)}`;
}

function sumarDias(fecha, n) {
  const d = new Date(fecha);
  d.setDate(d.getDate() + n);
  return d;
}

// Frecuencia de medicación → texto. `frecuencia`: 'una' | 'diaria' | 'dia_por_medio' | 'semanal' | 'horas' | 'dias'
export function textoFrecuencia({ frecuencia, cadaHoras, cadaDias, horarios }) {
  const hs = listaHorarios(horarios);
  const aLas = hs ? ` a las ${hs}` : '';
  switch (frecuencia) {
    case 'diaria': return `todos los días${aLas}`;
    case 'dia_por_medio': return `día por medio${aLas}`;
    case 'semanal': return `una vez por semana${aLas}`;
    case 'horas': return cadaHoras ? `cada ${plural(Number(cadaHoras), 'hora')}` : 'cada … horas';
    case 'dias': return cadaDias ? `cada ${plural(Number(cadaDias), 'día')}${aLas}` : `cada … días${aLas}`;
    default: return '';
  }
}

// Partes en negrita (lo que se cargó) y partes normales: el componente las pinta. Devuelve [{ t, fuerte }].
export function armarResumen(f, ahora = new Date()) {
  const p = [];
  const fuerte = (t) => p.push({ t, fuerte: true });
  const normal = (t) => p.push({ t, fuerte: false });
  const quien = f.persona?.nombre;
  const esMascota = f.persona?.tipo === 'mascota';

  if (f.tipo === 'medicacion') {
    const med = [f.medicamento, f.dosis].filter(Boolean).join(' ');
    if (quien) { fuerte(quien); normal(esMascota ? ' va a recibir ' : ' va a tomar '); } else normal('Se va a tomar ');
    med ? fuerte(med) : normal('…');
    if (f.instrucciones) normal(` (${f.instrucciones.toLowerCase()})`);
    if (f.frecuencia === 'una') {
      if (f.fecha) { normal(' '); fuerte(cuandoDia(f.fecha, ahora)); }
      if (f.horarios.length) { normal(' a las '); fuerte(listaHorarios(f.horarios)); }
    } else if (f.frecuencia) {
      normal(' '); fuerte(textoFrecuencia(f));
      const dia = f.fecha ? cuandoDia(f.primerDia || f.fecha, ahora) : null;
      if (f.frecuencia === 'horas') {
        if (dia) normal(`, empezando ${dia}${f.horarios.length ? ` a las ${f.horarios[0]}` : ''}`);
      } else if (dia) normal(`, desde ${dia}`);
      if (f.hasta === 'sin_fin') { normal(' y '); fuerte('sin fecha de fin'); }
      else if (f.hasta === 'dias' && f.duranteDias && f.fecha) {
        normal(' '); fuerte(`por ${plural(Number(f.duranteDias), 'día')}`);
        normal(` (hasta el ${fechaCorta(sumarDias(f.fecha, Number(f.duranteDias) - 1), ahora)})`);
      } else if (f.hasta === 'fecha' && f.hastaFecha) { normal(' hasta el '); fuerte(fechaCorta(f.hastaFecha, ahora)); }
    }
    if (f.comprimidosCaja) normal(`. La caja trae ${plural(Number(f.comprimidosCaja), 'comprimido')}`);
  } else if (f.tipo === 'control') {
    if (quien) { fuerte(quien); normal(' tiene turno'); } else normal('Turno');
    if (f.profesional) { normal(' con '); fuerte(f.profesional); }
    if (f.especialidad) normal(` (${f.especialidad.toLowerCase()})`);
    if (f.fecha) { normal(' '); fuerte(cuandoDia(f.fecha, ahora)); }
    if (f.horarios.length) { normal(' a las '); fuerte(f.horarios[0]); }
    if (f.lugar) { normal(' en '); fuerte(f.lugar); }
    if (f.motivo) normal(`, por ${f.motivo.charAt(0).toLowerCase()}${f.motivo.slice(1)}`);
    if (f.repeticion) normal(`. Se repite ${f.repeticion.toLowerCase()}${f.veces ? `, ${plural(Number(f.veces), 'vez', 'veces')}` : ''}`);
  } else if (f.tipo === 'vacuna') {
    if (quien) { fuerte(quien); normal(esMascota ? ' recibe la vacuna ' : ' se da la vacuna '); } else normal('Vacuna ');
    f.vacuna ? fuerte(f.vacuna) : normal('…');
    if (f.numeroDosis) normal(` (${f.numeroDosis.toLowerCase()})`);
    if (f.fecha) { normal(' '); fuerte(cuandoDia(f.fecha, ahora)); }
    if (f.horarios.length) { normal(' a las '); fuerte(f.horarios[0]); }
    if (f.proximaDosis) { normal('. La próxima dosis queda para el '); fuerte(fechaCorta(f.proximaDosis, ahora)); }
  } else {
    return [];
  }
  normal('.');
  return p;
}
