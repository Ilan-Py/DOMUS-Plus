import React, { useRef, useState } from 'react';
import { mostrarToast } from '../components/ToastHost';
import useColumnInset from '../hooks/useColumnInset';
import useFirstErrorFocus from '../hooks/useFirstErrorFocus';
import { View, Text, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native';
import { colors } from '../theme/colors';
import { poppinsWeight } from '../theme/typography';
import { color, espacio, tactil } from '../theme/tokens';
import { useFamily } from '../context/FamilyContext';
import PressScale from '../components/PressScale';
import { confirmarDestructivo } from '../utils/confirm';
import api from '../api/client';
import FormField from '../components/FormField';
import PrimaryButton from '../components/PrimaryButton';
import SegmentedControl from '../components/SegmentedControl';
import ErrorBanner from '../components/ErrorBanner';
import DatePickerField, { formatDateOnly } from '../components/DatePickerField';
import Ilustracion from '../components/Ilustracion';
import { Chip, FilaChips, Etiqueta, NumeroEnChip, ElegirPersona, ElegirHorarios, EtiquetaResumen, IconoDeco } from '../components/CamposAviso';
import { propsDeEnlace } from '../utils/plataforma';
import { HealthFormTopbar } from './healthFormShared';
import { programarNotificacion, cancelarNotificacion } from '../utils/notifications';
import { parseFechaHora, parseApiDate } from '../utils/displayFormat';
import { hora as horaDe, plural } from '../utils/formato';
import { armarResumen } from '../utils/resumenAviso';
import { rangoRecordatorio, validarFechaRecordatorio } from '../utils/dateRules';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';

// Formulario de avisos: medicación, turno o vacuna. El título, el botón, la ilustración del encabezado, los campos y
// las opciones de repetición cambian con el tipo. Abajo, una etiqueta de papel arma la oración de lo que se va a
// guardar («Alan va a tomar Losartán 50 mg todos los días a las 08:00, desde hoy y sin fecha de fin»).
//
// Contrato con el backend (POST /api/recordatorios): una fila por toma. Medicación: `repetir_cada_dias` + `horarios`
// (varias veces por día) o `repetir_cada_horas`, y hasta cuándo: `hasta_fecha` o `sin_fin`. Turno: `repetir_cada_dias`
// + `repetir_veces`. Vacuna: sin repetición; `proxima_dosis` pasa a la libreta cuando se marca «dada».

// Mismo orden que el menú «Agregar» (lo más frecuente primero). Sin preelección: si no viene del menú, se elige (DOS-09).
const TIPO_OPTIONS = [
  { label: 'Medicación', value: 'medicacion' },
  { label: 'Turno o control', value: 'control' },
  { label: 'Vacuna', value: 'vacuna' },
];
const TITULO_NUEVO = { medicacion: 'Nueva medicación', control: 'Nuevo turno', vacuna: 'Nueva vacuna' };
const TITULO_EDITAR = { medicacion: 'Editar medicación', control: 'Editar turno', vacuna: 'Editar vacuna' };
const GUARDAR = { medicacion: 'Guardar medicación', control: 'Guardar turno', vacuna: 'Guardar vacuna' };
const ILUSTRACION = { medicacion: 'pastillero', control: 'portapapeles', vacuna: 'jeringa' };
const TIPOS_VALIDOS = TIPO_OPTIONS.map((opt) => opt.value);

const HORARIOS_COMUNES = { medicacion: ['08:00', '12:00', '20:00'], control: ['09:00', '11:00', '16:00'], vacuna: ['09:00', '11:00', '16:00'] };

// Medicación: cada cuánto. «Cada __ horas / días» llevan el número adentro del chip.
const FRECUENCIAS = [
  { valor: 'una', etiqueta: 'Una sola vez' },
  { valor: 'diaria', etiqueta: 'Todos los días', dias: 1 },
  { valor: 'dia_por_medio', etiqueta: 'Día por medio', dias: 2 },
  { valor: 'semanal', etiqueta: 'Una vez por semana', dias: 7 },
];
const HASTA = [
  { valor: 'sin_fin', etiqueta: 'Sin fecha de fin' },
  { valor: 'dias', etiqueta: 'Por __ días' },
  { valor: 'fecha', etiqueta: 'Hasta una fecha' },
];
const INSTRUCCIONES = ['Con comida', 'En ayunas', 'Antes de dormir'];
// Turno: se repite (un turno diario no tiene sentido; mínimo 7 días, igual que el backend).
const REPETICIONES_TURNO = { 'Cada semana': 7, 'Cada 15 días': 15, 'Cada mes': 30, 'Cada 6 meses': 182 };
const NUMERO_DOSIS = ['1.ª', '2.ª', '3.ª', 'Refuerzo', 'Única'];
const VECES_POR_DEFECTO = '6';

function conHora(fecha, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate(), h, m, 0, 0);
}
function hoySinHora() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
function sumarDias(fecha, n) {
  const d = new Date(fecha);
  d.setDate(d.getDate() + n);
  return d;
}
const esMismoDia = (a, b) => !!a && !!b && a.toDateString() === b.toDateString();

export default function AddReminderScreen({ navigation, route }) {
  const inset = useColumnInset();
  const { ref, focusFirst } = useFirstErrorFocus();
  const params = route.params || {};
  const { vacunaId, tratamientoId, editando } = params;
  const isEditing = !!editando;
  const { width } = useWindowDimensions();
  const dosColumnas = width >= 600;

  const fechaHoraEditando = editando ? parseFechaHora(editando.fecha_hora) : null;
  const tipoInicial = TIPOS_VALIDOS.includes(editando?.tipo) ? editando.tipo : TIPOS_VALIDOS.includes(params.tipo) ? params.tipo : '';

  // Desde «+ Agregar para este día» del Calendario llega `fechaInicial` (clave AAAA-M-D, mes desde 0). Si no, hoy.
  const fechaInicial = (() => {
    if (fechaHoraEditando) return fechaHoraEditando;
    if (params.fechaInicial) {
      const [y, m, d] = String(params.fechaInicial).split('-').map(Number);
      if (Number.isFinite(y)) return new Date(y, m, d);
    }
    return hoySinHora();
  })();

  // ¿Para quién?: integrantes y mascotas con su avatar. Si se llega desde la ficha de alguien, ya viene elegido.
  const { integrantes, mascotas } = useFamily();
  const miembros = [
    ...integrantes.map((m) => ({ ...m, clave: `integrante:${m.id}`, tipo: 'integrante', avatarId: m.avatar_id, fotoUrl: m.foto_url })),
    ...mascotas.map((m) => ({ ...m, clave: `mascota:${m.id}`, tipo: 'mascota', avatarId: m.avatar_id, fotoUrl: m.foto_url })),
  ].map((m, _, todos) => ({
    ...m,
    etiqueta: todos.filter((o) => o.nombre === m.nombre).length > 1 ? `${m.nombre} (${m.tipo})` : m.nombre,
  }));
  const claveInicial = editando?.integrante_id
    ? `integrante:${editando.integrante_id}`
    : editando?.mascota_id
      ? `mascota:${editando.mascota_id}`
      : params.ownerTipo && params.ownerId
        ? `${params.ownerTipo}:${params.ownerId}`
        : miembros.length === 1
          ? miembros[0].clave // DOS-09: si hay una sola persona o mascota, ya está elegida
          : '';

  const inicial = {
    tipo: tipoInicial,
    paraClave: claveInicial,
    descripcion: editando?.descripcion || '',
    dosis: '',
    instrucciones: editando?.instrucciones || '',
    comprimidosCaja: editando?.comprimidos_caja ? String(editando.comprimidos_caja) : '',
    nota: editando?.nota || '',
    profesional: editando?.profesional || '',
    especialidad: editando?.especialidad || '',
    lugar: editando?.lugar || '',
    motivo: editando?.motivo || '',
    numeroDosis: editando?.numero_dosis || '',
    proximaDosis: editando?.proxima_dosis ? parseApiDate(editando.proxima_dosis) : null,
    fecha: fechaInicial,
    horarios: fechaHoraEditando ? [horaDe(fechaHoraEditando)] : [],
    frecuencia: '',
    cadaHoras: '8',
    cadaDias: '3',
    hasta: '',
    duranteDias: '7',
    hastaFecha: null,
    repeticion: '',
    cadaDiasTurno: '',
    veces: VECES_POR_DEFECTO,
  };
  const [f, setF] = useState(inicial);
  const inicialRef = useRef(inicial);
  const set = (cambios) => setF((prev) => ({ ...prev, ...cambios }));

  const [errores, setErrores] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [masDatos, setMasDatos] = useState(!!(editando?.comprimidos_caja || editando?.nota));

  const isDirty = JSON.stringify(f) !== JSON.stringify(inicialRef.current);
  const { allowNextRemove } = useUnsavedChangesGuard(navigation, isDirty);

  const { tipo } = f;
  const persona = miembros.find((m) => m.clave === f.paraClave);
  const esMed = tipo === 'medicacion';
  const frecuencia = FRECUENCIAS.find((x) => x.valor === f.frecuencia);
  const seRepite = esMed && !!f.frecuencia && f.frecuencia !== 'una';
  const porHoras = esMed && f.frecuencia === 'horas';
  // Varios horarios por día sólo en medicación (y no en «cada tantas horas», que va desde la primera toma).
  const variosHorarios = esMed && !porHoras && !isEditing;
  const ahora = new Date();
  const esHoy = esMismoDia(f.fecha, ahora);
  const pasadosHoy = esHoy ? HORARIOS_COMUNES[tipo || 'medicacion'].filter((h) => conHora(f.fecha, h) <= ahora) : [];
  // Si hoy ya pasaron todos los horarios elegidos, una toma que se repite empieza mañana.
  const primerDia = seRepite && !porHoras && esHoy && f.horarios.length && f.horarios.every((h) => conHora(f.fecha, h) <= ahora)
    ? sumarDias(f.fecha, 1)
    : f.fecha;

  const resumen = armarResumen({
    ...f,
    medicamento: f.descripcion.trim(),
    vacuna: f.descripcion.trim(),
    dosis: f.dosis.trim(),
    persona,
    primerDia,
    repeticion: tipo === 'control' ? (REPETICIONES_TURNO[f.repeticion] ? f.repeticion : f.repeticion === 'dias' && f.cadaDiasTurno ? `cada ${f.cadaDiasTurno} días` : '') : '',
    veces: tipo === 'control' && f.repeticion ? f.veces : '',
    frecuencia: isEditing ? 'una' : f.frecuencia,
  });

  function cambiarTipo(nuevo) {
    set({ tipo: nuevo, frecuencia: '', hasta: '', repeticion: '', horarios: f.horarios.slice(0, 1) });
    setErrores({});
  }

  // ---------------- guardar ----------------
  function validar() {
    const e = {};
    if (!tipo) e.tipo = 'Elegí qué es: una medicación, un turno o una vacuna.';
    if (esMed && !f.descripcion.trim()) e.medicamento = 'Escribí el nombre del medicamento.';
    if (!f.fecha) e.fecha = 'Elegí la fecha.';
    if (esMed && !isEditing && !f.frecuencia) e.frecuencia = 'Elegí cada cuánto se toma.';
    if (!f.horarios.length) e.horarios = porHoras ? 'Elegí la hora de la primera toma.' : 'Elegí a qué hora.';
    if (porHoras) {
      const h = Number(f.cadaHoras);
      if (!Number.isInteger(h) || h < 1 || h > 24) e.frecuencia = 'Escribí cada cuántas horas, entre 1 y 24.';
    }
    if (esMed && f.frecuencia === 'dias') {
      const d = Number(f.cadaDias);
      if (!Number.isInteger(d) || d < 1 || d > 365) e.frecuencia = 'Escribí cada cuántos días, entre 1 y 365.';
    }
    if (seRepite && !isEditing) {
      if (!f.hasta) e.hasta = 'Elegí hasta cuándo.';
      if (f.hasta === 'dias') {
        const n = Number(f.duranteDias);
        if (!Number.isInteger(n) || n < 1 || n > 365) e.hasta = 'Escribí por cuántos días, entre 1 y 365.';
      }
      if (f.hasta === 'fecha' && (!f.hastaFecha || f.hastaFecha < hoySinHora() || (f.fecha && f.hastaFecha < f.fecha))) {
        e.hasta = 'Elegí una fecha de fin igual o posterior al inicio.';
      }
    }
    if (tipo === 'control' && f.repeticion && !isEditing) {
      const cada = REPETICIONES_TURNO[f.repeticion] ?? Number(f.cadaDiasTurno);
      const veces = Number(f.veces);
      if (!Number.isInteger(cada) || cada < 7 || cada > 365) e.repeticion = 'Un turno se repite cada 7 días o más (hasta 365).';
      else if (!Number.isInteger(veces) || veces < 2 || veces > 100) e.repeticion = 'La cantidad de veces tiene que estar entre 2 y 100.';
    }
    if (tipo === 'vacuna' && f.proximaDosis && f.fecha && f.proximaDosis <= f.fecha) e.proximaDosis = 'La próxima dosis tiene que ser después de esta.';
    if (f.comprimidosCaja && !(Number(f.comprimidosCaja) >= 1 && Number(f.comprimidosCaja) <= 1000)) {
      e.comprimidos = 'Escribí un número entre 1 y 1000.';
      setMasDatos(true);
    }

    // Una toma de una sola vez (o un turno, o una vacuna) tiene que ser a futuro.
    if (!e.fecha && !e.horarios && (!seRepite || porHoras)) {
      const primero = conHora(f.fecha, [...f.horarios].sort()[0]);
      const todasPasadas = f.horarios.every((h) => conHora(f.fecha, h) <= ahora);
      if ((porHoras ? primero <= ahora : todasPasadas)) {
        e.horarios = 'Ese horario ya pasó. Elegí otro, u otro día. Para anotar una dosis que ya se dio, marcala en Hoy.';
      } else {
        const errRango = validarFechaRecordatorio(primero);
        if (errRango) e.fecha = errRango;
      }
    }
    return e;
  }

  function detalle() {
    const de = (t, v) => (tipo === t && v !== '' && v !== null && v !== undefined ? v : null);
    return {
      instrucciones: de('medicacion', f.instrucciones),
      comprimidos_caja: de('medicacion', f.comprimidosCaja ? Number(f.comprimidosCaja) : null),
      nota: f.nota.trim() || null,
      profesional: de('control', f.profesional.trim()),
      especialidad: de('control', f.especialidad.trim()),
      lugar: de('control', f.lugar.trim()),
      motivo: de('control', f.motivo.trim()),
      numero_dosis: de('vacuna', f.numeroDosis),
      proxima_dosis: de('vacuna', f.proximaDosis ? formatDateOnly(f.proximaDosis) : null),
    };
  }

  async function handleGuardar() {
    const e = validar();
    setErrores(e);
    setFormError('');
    if (Object.keys(e).length) {
      // En el orden de la pantalla: el primero con error recibe el foco (y en el celular, se desplaza hasta él).
      focusFirst([
        [!!e.medicamento, 'medicamento'],
        [!!e.frecuencia, 'frecuencia'],
        [!!e.fecha, 'fecha'],
        [!!e.horarios, 'horarios'],
        [!!e.hasta, 'hasta'],
        [!!e.repeticion, 'repeticion'],
        [!!e.proximaDosis, 'proximaDosis'],
        [!!e.comprimidos, 'comprimidos'],
      ]);
      return;
    }

    const horarios = [...f.horarios].sort();
    const descripcionFinal = esMed ? [f.descripcion.trim(), f.dosis.trim()].filter(Boolean).join(' ') : f.descripcion.trim();
    const paraCampos = persona ? (persona.tipo === 'integrante' ? { integrante_id: persona.id } : { mascota_id: persona.id }) : {};
    const primerInstante = conHora(f.fecha, horarios[0]);
    const base = {
      tipo,
      fecha_hora: primerInstante.toISOString(),
      descripcion: descripcionFinal || undefined,
      ...detalle(),
    };

    setSaving(true);
    try {
      let recordatorioId;
      let cantidad = 1;
      if (isEditing) {
        await api.patch(`/api/recordatorios/${editando.id}`, {
          ...base,
          // Siempre se manda «para quién» al editar (vacío = sin asignar).
          integrante_id: paraCampos.integrante_id ?? null,
          mascota_id: paraCampos.mascota_id ?? null,
        });
        recordatorioId = editando.id;
      } else {
        const repeticion = {};
        if (esMed) {
          if (porHoras) repeticion.repetir_cada_horas = Number(f.cadaHoras);
          else {
            if (horarios.length > 1) repeticion.horarios = horarios;
            if (seRepite) repeticion.repetir_cada_dias = frecuencia?.dias || Number(f.cadaDias);
          }
          if (seRepite) {
            if (f.hasta === 'sin_fin') repeticion.sin_fin = true;
            if (f.hasta === 'dias') repeticion.hasta_fecha = formatDateOnly(sumarDias(f.fecha, Number(f.duranteDias) - 1));
            if (f.hasta === 'fecha') repeticion.hasta_fecha = formatDateOnly(f.hastaFecha);
          }
        } else if (tipo === 'control' && f.repeticion) {
          repeticion.repetir_cada_dias = REPETICIONES_TURNO[f.repeticion] ?? Number(f.cadaDiasTurno);
          repeticion.repetir_veces = Number(f.veces);
        }
        const creado = await api.post('/api/recordatorios', {
          ...base,
          // Con varios horarios, la primera toma la calcula el servidor (saltea las que ya pasaron hoy).
          vacuna_id: vacunaId || undefined,
          tratamiento_id: tratamientoId || undefined,
          ...paraCampos,
          ...repeticion,
        });
        recordatorioId = creado.id;
        cantidad = creado.cantidad || 1;
      }
      // La notificación del dispositivo se programa para la primera toma; si falla, el aviso ya quedó guardado.
      (isEditing ? cancelarNotificacion(recordatorioId) : Promise.resolve())
        .then(() => programarNotificacion({ id: recordatorioId, tipo, fecha_hora: base.fecha_hora, descripcion: descripcionFinal }))
        .catch(() => {});
      allowNextRemove();
      const queEs = descripcionFinal || TIPO_OPTIONS.find((o) => o.value === tipo).label;
      mostrarToast(isEditing ? 'Cambios guardados' : `Listo: ${queEs}${cantidad > 1 ? ` (${plural(cantidad, 'aviso')})` : ''}`);
      setSaved(true);
      setTimeout(() => navigation.goBack(), 380);
    } catch (err) {
      setFormError(err.mensaje);
    } finally {
      setSaving(false);
    }
  }

  function confirmarEliminar() {
    confirmarDestructivo(
      `¿Eliminar ${editando?.descripcion ? `«${editando.descripcion}»` : 'este aviso'}?`,
      'Lo dejan de ver todos en la familia. No se puede recuperar.',
      async () => {
        setEliminando(true);
        setFormError('');
        try {
          await api.delete(`/api/recordatorios/${editando.id}`);
          await cancelarNotificacion(editando.id).catch(() => {});
          allowNextRemove();
          navigation.goBack();
        } catch (err) {
          setFormError(err.mensaje);
          setEliminando(false);
        }
      }
    );
  }

  // ---------------- campos ----------------
  const col = dosColumnas ? styles.twoCols : null;
  const campoCol = [styles.field, dosColumnas && styles.col];

  const camposMedicacion = (
    <>
      <View style={col}>
        <FormField
          inputRef={ref('medicamento')}
          label="Medicamento"
          value={f.descripcion}
          onChangeText={(t) => { set({ descripcion: t }); setErrores((x) => ({ ...x, medicamento: null })); }}
          placeholder="Losartán…"
          error={errores.medicamento || ''}
          style={campoCol}
        />
        {!isEditing && (
          <FormField label="Dosis (opcional)" value={f.dosis} onChangeText={(t) => set({ dosis: t })} placeholder="50 mg, 1 comprimido…" style={campoCol} />
        )}
      </View>
      <View style={styles.field}>
        <Etiqueta>Instrucciones (opcional)</Etiqueta>
        <FilaChips etiqueta="Instrucciones">
          {INSTRUCCIONES.map((i) => (
            <Chip key={i} etiqueta={i} elegido={f.instrucciones === i} onPress={() => set({ instrucciones: f.instrucciones === i ? '' : i })} />
          ))}
        </FilaChips>
      </View>
    </>
  );

  const camposTurno = (
    <>
      <View style={col}>
        <FormField label="Profesional (opcional)" value={f.profesional} onChangeText={(t) => set({ profesional: t })} placeholder="Dra. Paz…" style={campoCol} />
        <FormField label="Especialidad (opcional)" value={f.especialidad} onChangeText={(t) => set({ especialidad: t })} placeholder="Cardiología…" style={campoCol} />
      </View>
      <View style={styles.field}>
        <FormField label="Lugar (opcional)" value={f.lugar} onChangeText={(t) => set({ lugar: t })} placeholder="Bv. Gálvez 1500, Santa Fe…" autoComplete="street-address" style={{ paddingBottom: 0 }} />
        {!!f.lugar.trim() && (
          <PressScale
            contentStyle={styles.enlace}
            {...propsDeEnlace(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(f.lugar.trim())}`, { nuevaPestana: true })}
            accessibilityLabel={`Ver ${f.lugar.trim()} en el mapa`}
          >
            <IconoDeco name="map-outline" size={18} color={color.terracotaTexto} />
            <Text style={styles.enlaceTexto}>Ver en el mapa</Text>
          </PressScale>
        )}
      </View>
      <FormField label="Motivo (opcional)" value={f.motivo} onChangeText={(t) => set({ motivo: t })} placeholder="Control anual, resultados de análisis…" style={styles.field} />
    </>
  );

  const camposVacuna = (
    <>
      <FormField label="¿Qué vacuna? (opcional)" value={f.descripcion} onChangeText={(t) => set({ descripcion: t })} placeholder="Antigripal…" style={styles.field} />
      <View style={styles.field}>
        <Etiqueta>Número de dosis (opcional)</Etiqueta>
        <FilaChips etiqueta="Número de dosis">
          {NUMERO_DOSIS.map((n) => (
            <Chip key={n} etiqueta={n} elegido={f.numeroDosis === n} onPress={() => set({ numeroDosis: f.numeroDosis === n ? '' : n })} />
          ))}
        </FilaChips>
      </View>
    </>
  );

  // Cuándo: fecha + horarios + (medicación) cada cuánto y hasta cuándo, o (turno) si se repite.
  const fechaCampo = (
    <DatePickerField
      inputRef={ref('fecha')}
      label={seRepite ? 'Desde' : 'Fecha'}
      value={f.fecha}
      onChange={(d) => { set({ fecha: d }); setErrores((x) => ({ ...x, fecha: null })); }}
      mode="date"
      minimumDate={rangoRecordatorio().min}
      maximumDate={rangoRecordatorio().max}
      error={errores.fecha || ''}
      style={styles.field}
    />
  );

  const frecuenciaCampo = esMed && !isEditing && (
    <View style={styles.field}>
      <Etiqueta inputRef={ref('frecuencia')} error={errores.frecuencia}>¿Cada cuánto?</Etiqueta>
      <FilaChips etiqueta="¿Cada cuánto?">
        {FRECUENCIAS.map((x) => (
          <Chip key={x.valor} etiqueta={x.etiqueta} elegido={f.frecuencia === x.valor} onPress={() => { set({ frecuencia: x.valor }); setErrores((e) => ({ ...e, frecuencia: null })); }} />
        ))}
        <NumeroEnChip
          antes="Cada"
          despues="horas"
          valor={f.cadaHoras}
          onChange={(t) => set({ cadaHoras: t })}
          elegido={f.frecuencia === 'horas'}
          onElegir={() => { set({ frecuencia: 'horas', horarios: f.horarios.slice(0, 1) }); setErrores((e) => ({ ...e, frecuencia: null })); }}
          max={2}
          opcion="Cada tantas horas"
          accessibilityLabel="Cada cuántas horas"
        />
        <NumeroEnChip
          antes="Cada"
          despues="días"
          valor={f.cadaDias}
          onChange={(t) => set({ cadaDias: t })}
          elegido={f.frecuencia === 'dias'}
          onElegir={() => { set({ frecuencia: 'dias' }); setErrores((e) => ({ ...e, frecuencia: null })); }}
          opcion="Cada tantos días"
          accessibilityLabel="Cada cuántos días"
        />
      </FilaChips>
    </View>
  );

  const horariosCampo = (
    <View style={styles.field}>
      <Etiqueta
        inputRef={ref('horarios')}
        error={errores.horarios}
        ayuda={variosHorarios ? 'Podés elegir varios: 08:00 y 20:00 son 2 veces por día.' : porHoras ? 'Las demás se calculan solas.' : null}
      >
        {porHoras ? 'Primera toma' : variosHorarios ? '¿A qué hora? (uno o varios)' : '¿A qué hora?'}
      </Etiqueta>
      <ElegirHorarios
        comunes={HORARIOS_COMUNES[tipo || 'medicacion']}
        valor={f.horarios}
        onChange={(hs) => { set({ horarios: hs }); setErrores((x) => ({ ...x, horarios: null })); }}
        multiple={variosHorarios}
        etiquetaGrupo={porHoras ? 'Primera toma' : '¿A qué hora?'}
        pasados={seRepite && !porHoras ? [] : pasadosHoy}
      />
    </View>
  );

  const hastaCampo = seRepite && !isEditing && (
    <View style={styles.field}>
      <Etiqueta inputRef={ref('hasta')} error={errores.hasta}>¿Hasta cuándo?</Etiqueta>
      <FilaChips etiqueta="¿Hasta cuándo?">
        <Chip etiqueta="Sin fecha de fin" elegido={f.hasta === 'sin_fin'} onPress={() => { set({ hasta: 'sin_fin' }); setErrores((e) => ({ ...e, hasta: null })); }} />
        <NumeroEnChip
          antes="Por"
          despues="días"
          valor={f.duranteDias}
          onChange={(t) => set({ duranteDias: t })}
          elegido={f.hasta === 'dias'}
          onElegir={() => { set({ hasta: 'dias' }); setErrores((e) => ({ ...e, hasta: null })); }}
          opcion="Por tantos días"
          accessibilityLabel="Por cuántos días"
        />
        <Chip etiqueta="Hasta una fecha" elegido={f.hasta === 'fecha'} onPress={() => { set({ hasta: 'fecha' }); setErrores((e) => ({ ...e, hasta: null })); }} />
      </FilaChips>
      {f.hasta === 'fecha' && (
        <DatePickerField
          label="Último día"
          value={f.hastaFecha}
          onChange={(d) => set({ hastaFecha: d })}
          mode="date"
          minimumDate={f.fecha || hoySinHora()}
          maximumDate={sumarDias(hoySinHora(), 365)}
          style={{ paddingTop: espacio[4] }}
        />
      )}
    </View>
  );

  const repeticionTurno = tipo === 'control' && !isEditing && (
    <View style={styles.field}>
      <Etiqueta inputRef={ref('repeticion')} error={errores.repeticion}>¿Se repite? (opcional)</Etiqueta>
      <FilaChips etiqueta="¿Se repite?">
        {Object.keys(REPETICIONES_TURNO).map((r) => (
          <Chip key={r} etiqueta={r} elegido={f.repeticion === r} onPress={() => set({ repeticion: f.repeticion === r ? '' : r })} />
        ))}
        <NumeroEnChip
          antes="Cada"
          despues="días"
          valor={f.cadaDiasTurno}
          onChange={(t) => set({ cadaDiasTurno: t })}
          elegido={f.repeticion === 'dias'}
          onElegir={() => set({ repeticion: f.repeticion === 'dias' ? '' : 'dias' })}
          opcion="Cada tantos días"
          accessibilityLabel="Cada cuántos días se repite el turno"
        />
      </FilaChips>
      {!!f.repeticion && (
        <FormField
          label="Cuántas veces en total"
          value={f.veces}
          onChangeText={(t) => set({ veces: t.replace(/\D/g, '') })}
          keyboardType="number-pad"
          style={{ paddingTop: espacio[4], paddingBottom: 0 }}
        />
      )}
    </View>
  );

  const proximaVacuna = tipo === 'vacuna' && (
    <DatePickerField
      inputRef={ref('proximaDosis')}
      label="Fecha de la próxima dosis (opcional)"
      value={f.proximaDosis}
      onChange={(d) => { set({ proximaDosis: d }); setErrores((x) => ({ ...x, proximaDosis: null })); }}
      mode="date"
      minimumDate={f.fecha ? sumarDias(f.fecha, 1) : hoySinHora()}
      error={errores.proximaDosis || ''}
      style={styles.field}
    />
  );

  // Opcionales: comprimidos en la caja (para el aviso de «te quedan pocos», sólo medicación) y una nota.
  const opcionales = !!tipo && (
    <View style={styles.field}>
      <PressScale
        contentStyle={styles.masDatos}
        onPress={() => setMasDatos((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: masDatos }}
        accessibilityLabel={masDatos ? 'Ocultar más datos' : 'Agregar más datos'}
      >
        <IconoDeco name={masDatos ? 'chevron-up' : 'add'} size={18} color={color.terracotaTexto} />
        <Text style={styles.enlaceTexto}>{esMed ? 'Comprimidos en la caja y nota (opcional)' : 'Nota (opcional)'}</Text>
      </PressScale>
      {masDatos && (
        <View style={{ gap: espacio[4], paddingTop: espacio[3] }}>
          {esMed && (
            <FormField
              inputRef={ref('comprimidos')}
              label="Comprimidos en la caja (te avisamos cuando queden pocos)"
              value={f.comprimidosCaja}
              onChangeText={(t) => set({ comprimidosCaja: t.replace(/\D/g, '').slice(0, 4) })}
              keyboardType="number-pad"
              placeholder="30…"
              error={errores.comprimidos || ''}
              style={{ paddingBottom: 0 }}
            />
          )}
          <FormField
            label="Nota"
            value={f.nota}
            onChangeText={(t) => set({ nota: t.slice(0, 500) })}
            placeholder={esMed ? 'La pastilla blanca, no la rosa…' : tipo === 'control' ? 'Llevar los análisis de octubre…' : 'Llevar la libreta…'}
            multiline
            style={{ paddingBottom: 0 }}
          />
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <HealthFormTopbar navigation={navigation} title={(isEditing ? TITULO_EDITAR : TITULO_NUEVO)[tipo] || (isEditing ? 'Editar aviso' : 'Nuevo aviso')} />

      <ScrollView contentContainerStyle={[styles.scroll, { paddingHorizontal: 20 + inset }]}>
        <View style={styles.card}>
          {/* Encabezado de papel: la ilustración cambia con el tipo (pastillero, portapapeles o jeringa). */}
          <View style={styles.ilustracion} pointerEvents="none">
            <Ilustracion key={tipo || 'ninguno'} nombre={ILUSTRACION[tipo] || 'calendario'} size={88} />
          </View>

          <Text style={styles.label}>¿Qué es?</Text>
          <SegmentedControl options={TIPO_OPTIONS} selectedValue={tipo} onChange={cambiarTipo} style={styles.segmented} />
          {!!errores.tipo && <Text style={styles.errorCampo} accessibilityRole="alert">{errores.tipo}</Text>}

          {miembros.length > 0 && (
            <View style={styles.field}>
              <Etiqueta>¿Para quién?</Etiqueta>
              <ElegirPersona miembros={miembros} valor={f.paraClave} onChange={(c) => set({ paraClave: c })} />
            </View>
          )}

          {tipo === 'medicacion' && camposMedicacion}
          {tipo === 'control' && camposTurno}
          {tipo === 'vacuna' && camposVacuna}

          {!!tipo && (
            <>
              <View style={styles.separador} />
              <Text style={styles.subtitulo}>Cuándo</Text>
              {frecuenciaCampo}
              {fechaCampo}
              {horariosCampo}
              {hastaCampo}
              {repeticionTurno}
              {proximaVacuna}
              {opcionales}
            </>
          )}

          {!!formError && (
            <View style={styles.field}>
              <ErrorBanner message={formError} />
            </View>
          )}

          <EtiquetaResumen partes={resumen} />

          <View style={styles.formActions}>
            <PrimaryButton
              title={isEditing ? 'Guardar cambios' : GUARDAR[tipo] || 'Guardar'}
              onPress={handleGuardar}
              loading={saving}
              success={saved}
              disabled={eliminando}
              variant="accent"
            />
            {isEditing && (
              <PressScale contentStyle={styles.deleteBtn} onPress={confirmarEliminar} disabled={saving || eliminando} accessibilityLabel="Eliminar este aviso">
                <Text style={styles.deleteText}>{eliminando ? 'Eliminando…' : 'Eliminar este aviso'}</Text>
              </PressScale>
            )}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  errorCampo: { fontSize: 14, lineHeight: 20, fontFamily: poppinsWeight('600'), color: '#A6291B', marginTop: -8, marginBottom: 16 },
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 20, paddingTop: 48, paddingBottom: 112 },
  card: {
    position: 'relative',
    backgroundColor: colors.glassStrong,
    borderWidth: 1,
    borderColor: colors.borderCard,
    borderRadius: 16,
    padding: 24,
    paddingTop: 28,
  },
  // Recorte apoyado sobre el borde superior de la tarjeta, a la derecha.
  ilustracion: { position: 'absolute', top: -44, right: 16 },
  label: { fontSize: 16, fontFamily: poppinsWeight('600'), color: colors.ink, marginBottom: 8 },
  subtitulo: { fontSize: 20, lineHeight: 28, fontFamily: 'Lora_700Bold', color: colors.ink, marginBottom: espacio[3] },
  separador: { height: 1, backgroundColor: color.linea, marginBottom: espacio[5], marginTop: espacio[1] },
  segmented: { marginHorizontal: 0, marginTop: 0, marginBottom: 20 },
  twoCols: { flexDirection: 'row', gap: 16 },
  col: { flex: 1 },
  field: { paddingBottom: 20 },
  enlace: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: tactil.minimo },
  enlaceTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: color.terracotaTexto },
  masDatos: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: tactil.minimo },
  formActions: { gap: 8, marginTop: 4 },
  deleteBtn: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontSize: 16, fontFamily: poppinsWeight('600'), color: colors.limeDeep },
});
