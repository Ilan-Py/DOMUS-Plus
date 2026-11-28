// «Toma actualmente» de la ficha de emergencia: sale de la medicación programada en el Calendario (una sola fuente
// de verdad; si se cargara también a mano, se desactualiza). Cada serie de tomas es un medicamento:
//   «Losartán 50 mg» · «2 por día (08:00 y 20:00)» · «Con comida»
// Los tratamientos vigentes de la libreta que no tienen tomas en el Calendario se suman al final, aclarado, para que
// el médico no se pierda nada.
import { parseFechaHora, parseApiDate } from './displayFormat';
import { hora } from './formato';
import { listaHorarios } from './resumenAviso';

function frecuencia(serie) {
  const r = serie[0];
  if (r.repeticion_horas) return `cada ${r.repeticion_horas} h`;
  const horarios = [...new Set(serie.map((x) => hora(x.fecha)))].sort();
  const n = horarios.length;
  const aLas = ` (${listaHorarios(horarios)})`;
  switch (r.repeticion_dias) {
    case 1: return `${n} por día${aLas}`;
    case 2: return `día por medio${aLas}`;
    case 7: return `${n === 1 ? '1 vez' : `${n} veces`} por semana${aLas}`;
    case null:
    case undefined:
      return n > 1 ? `${n} veces, el ${r.fecha.getDate()}/${r.fecha.getMonth() + 1}${aLas}` : `una vez, el ${r.fecha.getDate()}/${r.fecha.getMonth() + 1} a las ${horarios[0]}`;
    default: return `cada ${r.repeticion_dias} días${aLas}`;
  }
}

// `recordatorios`: lo que devuelve /api/recordatorios (sin preparar). Devuelve [{ clave, nombre, detalle, extra }].
export function tomaActual(recordatorios, integranteId, tratamientos = []) {
  // Desde el principio de hoy: una toma de esta mañana sigue contando; una suelta de ayer, no.
  const desde = new Date();
  desde.setHours(0, 0, 0, 0);
  const propias = (recordatorios || [])
    .filter((r) => r.tipo === 'medicacion' && r.integrante_id === integranteId && r.estado === 'pendiente')
    .map((r) => ({ ...r, fecha: parseFechaHora(r.fecha_hora) }))
    .filter((r) => r.fecha && r.fecha >= desde);
  const series = {};
  propias.forEach((r) => {
    const clave = r.serie_id || `r${r.id}`;
    (series[clave] = series[clave] || []).push(r);
  });
  const lista = Object.entries(series).map(([clave, serie]) => {
    serie.sort((a, b) => a.fecha - b.fecha);
    // Para contar horarios por día alcanza con los próximos 7 días de la serie.
    const semana = serie.filter((x) => x.fecha - serie[0].fecha < 7 * 24 * 60 * 60 * 1000);
    return {
      clave,
      nombre: serie[0].descripcion || 'Medicación sin nombre',
      detalle: frecuencia(semana),
      extra: serie[0].instrucciones || null,
    };
  });

  // Un tratamiento ya está en el Calendario si el nombre del medicamento (su primera palabra: «Losartán») aparece en
  // alguna de las tomas programadas.
  const nombres = lista.map((t) => t.nombre.toLowerCase());
  const primeraPalabra = (t) => String(t || '').trim().toLowerCase().split(/\s+/)[0];
  tratamientos
    .filter((t) => {
      const fin = t.fecha_fin ? parseApiDate(t.fecha_fin) : null;
      return !fin || fin >= desde;
    })
    .filter((t) => !nombres.some((n) => n.includes(primeraPalabra(t.medicacion))))
    .forEach((t) => lista.push({ clave: `t${t.id}`, nombre: t.medicacion, detalle: t.descripcion || null, extra: 'sin horarios en el calendario' }));

  return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}
