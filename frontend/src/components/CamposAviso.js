import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PressScale from './PressScale';
import EntityAvatar from './EntityAvatar';
import DatePickerField from './DatePickerField';
import { poppinsWeight } from '../theme/typography';
import { color, texto, espacio, radio, tactil } from '../theme/tokens';
import { esEscritorio } from '../utils/plataforma';

// Piezas del formulario de avisos (AddReminderScreen). Todas son botones visibles de 48 px (nada escondido en un
// desplegable) y lo elegido se ve con relleno terracota y tilde, no sólo por color.

// Ícono decorativo: el lector de pantalla lo saltea (en web, Ionicons es un glifo que se leería como un carácter raro).
export function IconoDeco(props) {
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ionicons {...props} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Chip de opción. `multiple`: se pueden elegir varios (checkbox); si no, uno solo del grupo (radio).
// `accion`: no es una opción sino un botón con forma de chip («Otro horario», «Agregar»).
// ---------------------------------------------------------------------------
export function Chip({ etiqueta, elegido, onPress, disabled, icono, multiple = false, accion = false, accessibilityLabel, style }) {
  const [hover, setHover] = useState(false);
  return (
    <PressScale
      style={style}
      contentStyle={[estilos.chip, hover && !elegido && estilos.chipHover, elegido && estilos.chipElegido, disabled && estilos.chipApagado]}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      disabled={disabled}
      accessibilityRole={accion ? 'button' : multiple ? 'checkbox' : 'radio'}
      accessibilityState={accion ? { disabled: !!disabled } : { checked: !!elegido, disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel || etiqueta}
    >
      {elegido ? <IconoDeco name="checkmark" size={16} color={color.sobreColor} /> : icono ? <IconoDeco name={icono} size={16} color={color.tinta} /> : null}
      <Text style={[estilos.chipTexto, elegido && estilos.chipTextoElegido]}>{etiqueta}</Text>
    </PressScale>
  );
}

// Grupo de chips. Con `etiqueta`, el lector de pantalla lo anuncia como grupo («¿Hasta cuándo?, grupo de opciones»).
export function FilaChips({ children, etiqueta, multiple = false, style }) {
  return (
    <View
      style={[estilos.fila, style]}
      accessibilityRole={etiqueta ? (multiple ? 'group' : 'radiogroup') : undefined}
      accessibilityLabel={etiqueta}
    >
      {children}
    </View>
  );
}

// Título de un grupo de opciones, con ayuda y error. `inputRef` permite llevar el foco acá cuando el grupo tiene un
// error al guardar (useFirstErrorFocus): en web, el lector de pantalla lee el título y el error.
export function Etiqueta({ children, ayuda, error, inputRef }) {
  return (
    <View ref={inputRef} tabIndex={-1} style={estilos.etiquetaCaja} accessibilityLabel={error ? `${children}${/[?.!:]$/.test(String(children)) ? '' : ':'} ${error}` : undefined}>
      <Text style={estilos.etiqueta}>{children}</Text>
      {!!ayuda && <Text style={estilos.ayuda}>{ayuda}</Text>}
      {!!error && <Text style={estilos.error} accessibilityRole="alert">{error}</Text>}
    </View>
  );
}

// «Cada [8] horas»: sin elegir es un chip más; elegido, el chip queda marcado y al lado aparece el campo del número.
// (El campo no va adentro del botón: un control dentro de otro no se puede usar con teclado ni con lector.)
// `opcion`: cómo se lee el chip («Cada tantas horas»); `accessibilityLabel`: el del campo («Cada cuántas horas»).
export function NumeroEnChip({ antes, despues, valor, onChange, elegido, onElegir, max = 3, opcion, accessibilityLabel }) {
  const etiqueta = `${antes} ${elegido && valor ? valor : '__'} ${despues}`;
  return (
    <View style={estilos.numeroFila}>
      <Chip etiqueta={etiqueta} elegido={elegido} onPress={onElegir} accessibilityLabel={opcion || etiqueta} />
      {elegido && (
        <TextInput
          value={valor}
          onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, max))}
          keyboardType="number-pad"
          inputMode="numeric"
          autoFocus={esEscritorio()}
          style={estilos.numero}
          accessibilityLabel={accessibilityLabel}
          selectTextOnFocus
          autoComplete="off"
        />
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// ¿Para quién?: chips con avatar (foto, dibujo o iniciales) y el nombre.
// ---------------------------------------------------------------------------
function ChipPersona({ m, elegido, onPress }) {
  const [hover, setHover] = useState(false);
  return (
    <PressScale
      contentStyle={[estilos.persona, hover && !elegido && estilos.chipHover, elegido && estilos.chipElegido]}
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="radio"
      accessibilityState={{ checked: elegido }}
      accessibilityLabel={m.etiqueta}
    >
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <EntityAvatar
          avatarId={m.avatarId}
          type={m.tipo === 'mascota' ? 'pet' : 'person'}
          name={m.nombre}
          apellido={m.apellido}
          fotoUrl={m.fotoUrl}
          size={32}
        />
      </View>
      <Text style={[estilos.chipTexto, elegido && estilos.chipTextoElegido]}>{m.etiqueta}</Text>
      {elegido && <IconoDeco name="checkmark-circle" size={18} color={color.sobreColor} />}
    </PressScale>
  );
}

export function ElegirPersona({ miembros, valor, onChange }) {
  return (
    <FilaChips etiqueta="¿Para quién?">
      {miembros.map((m) => {
        const elegido = valor === m.clave;
        return <ChipPersona key={m.clave} m={m} elegido={elegido} onPress={() => onChange(elegido ? '' : m.clave)} />;
      })}
    </FilaChips>
  );
}

// ---------------------------------------------------------------------------
// Horarios: chips de horarios comunes + «Otro horario». Con `multiple` se eligen varios («2 veces por día»).
// `pasados`: horarios que hoy ya pasaron (se muestran apagados cuando la toma es de una sola vez).
// ---------------------------------------------------------------------------
const pad = (n) => String(n).padStart(2, '0');

export function ElegirHorarios({ comunes, valor, onChange, multiple = false, pasados = [], etiquetaAccesible = 'Horario', etiquetaGrupo = '¿A qué hora?' }) {
  const [otroAbierto, setOtroAbierto] = useState(false);
  const extras = valor.filter((h) => !comunes.includes(h));
  const todos = [...comunes, ...extras].sort();

  function alternar(h) {
    if (multiple) onChange(valor.includes(h) ? valor.filter((x) => x !== h) : [...valor, h].sort());
    else onChange(valor.includes(h) ? [] : [h]);
  }
  function agregarOtro(h) {
    if (!h) return;
    if (multiple) onChange(valor.includes(h) ? valor : [...valor, h].sort());
    else onChange([h]);
    setOtroAbierto(false);
  }

  return (
    <View style={{ gap: espacio[3] }}>
      <FilaChips etiqueta={etiquetaGrupo} multiple={multiple}>
        {todos.map((h) => (
          <Chip
            key={h}
            etiqueta={h}
            multiple={multiple}
            elegido={valor.includes(h)}
            disabled={pasados.includes(h) && !valor.includes(h)}
            onPress={() => alternar(h)}
            accessibilityLabel={`${etiquetaAccesible} ${h}${pasados.includes(h) ? ', ya pasó hoy' : ''}`}
          />
        ))}
        <Chip etiqueta="Otro horario" icono="time-outline" accion elegido={false} onPress={() => setOtroAbierto((v) => !v)} />
      </FilaChips>
      {otroAbierto && <OtroHorario onListo={agregarOtro} onCancelar={() => setOtroAbierto(false)} />}
    </View>
  );
}

// En web, un <input type="time"> grande (24 h); en el celular, el selector nativo.
function OtroHorario({ onListo, onCancelar }) {
  const [hora, setHora] = useState(null);
  if (Platform.OS === 'web') {
    return (
      <View style={estilos.otro}>
        <input
          type="time"
          name="otro_horario"
          autoComplete="off"
          step={300}
          lang="es-AR"
          aria-label="Otro horario"
          autoFocus={esEscritorio()}
          onChange={(e) => setHora(e.target.value || null)}
          onKeyDown={(e) => { if (e.key === 'Enter' && hora) onListo(hora); }}
          style={inputHora}
        />
        <Chip etiqueta="Agregar" accion elegido={false} icono="add" disabled={!hora} onPress={() => onListo(hora)} />
        <PressScale contentStyle={estilos.cancelar} onPress={onCancelar} accessibilityLabel="Cancelar">
          <Text style={estilos.cancelarTexto}>Cancelar</Text>
        </PressScale>
      </View>
    );
  }
  return (
    <View style={estilos.otro}>
      <DatePickerField
        label="Otro horario"
        value={hora}
        onChange={(d) => { setHora(d); onListo(`${pad(d.getHours())}:${pad(d.getMinutes())}`); }}
        mode="time"
        style={{ flex: 1 }}
      />
    </View>
  );
}

const inputHora = {
  fontSize: 28,
  fontFamily: 'PlusJakartaSans_600SemiBold',
  padding: '8px 14px',
  minHeight: 56,
  borderRadius: 10,
  border: `1.5px solid ${color.lineaFuerte}`,
  backgroundColor: color.cartulina,
  color: color.tinta,
  fontVariantNumeric: 'tabular-nums',
};

// ---------------------------------------------------------------------------
// Resumen: etiqueta de papel arriba del botón, con lo cargado en negrita.
// ---------------------------------------------------------------------------
export function EtiquetaResumen({ partes }) {
  if (!partes.length) return null;
  const textoPlano = partes.map((p) => p.t).join('');
  return (
    // Sin región en vivo: se anunciaría en cada tecla. El lector la lee al llegar, justo antes del botón de guardar.
    <View style={estilos.resumen} accessible accessibilityLabel={`Así queda: ${textoPlano}`}>
      <View style={estilos.cinta} aria-hidden />
      <Text style={[texto.sobretitulo, estilos.resumenTitulo]}>ASÍ QUEDA</Text>
      <Text style={estilos.resumenTexto}>
        {partes.map((p, i) => (
          <Text key={i} style={p.fuerte ? estilos.resumenFuerte : null}>{p.t}</Text>
        ))}
      </Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: tactil.comodo,
    paddingHorizontal: espacio[4],
    borderRadius: radio.pastilla,
    borderWidth: 1.5,
    borderColor: color.lineaFuerte,
    backgroundColor: color.cartulina,
  },
  chipHover: { backgroundColor: color.arena, borderColor: 'rgba(42, 36, 33, 0.4)' },
  chipElegido: { backgroundColor: color.terracota, borderColor: color.terracota },
  numeroFila: { flexDirection: 'row', alignItems: 'center', gap: espacio[2] },
  chipApagado: { opacity: 0.45 },
  chipTexto: { fontSize: 16, fontFamily: poppinsWeight('600'), color: color.tinta, fontVariant: ['tabular-nums'] },
  chipTextoElegido: { color: color.sobreColor },
  numero: {
    width: 64,
    height: tactil.comodo,
    borderRadius: radio.control,
    borderWidth: 1.5,
    borderColor: color.lineaFuerte,
    backgroundColor: color.cartulina,
    textAlign: 'center',
    fontSize: 17,
    fontFamily: poppinsWeight('700'),
    color: color.tinta,
  },
  persona: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espacio[2],
    minHeight: tactil.comodo,
    paddingLeft: 6,
    paddingRight: espacio[4],
    borderRadius: radio.pastilla,
    borderWidth: 1.5,
    borderColor: color.lineaFuerte,
    backgroundColor: color.cartulina,
  },
  etiquetaCaja: { gap: 2, marginBottom: espacio[2] },
  etiqueta: { fontSize: 16, fontFamily: poppinsWeight('600'), color: color.tinta },
  ayuda: { fontSize: 14, lineHeight: 20, color: color.texto },
  error: { fontSize: 14, lineHeight: 20, fontFamily: poppinsWeight('600'), color: color.error },
  otro: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: espacio[2] },
  cancelar: { minHeight: tactil.minimo, justifyContent: 'center', paddingHorizontal: espacio[2] },
  cancelarTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: color.terracotaTexto, textDecorationLine: 'underline' },
  // Etiqueta de papel: cartulina crema con una tira de cinta arriba, sombra corrida (sin blur).
  resumen: {
    position: 'relative',
    marginTop: espacio[2],
    marginBottom: espacio[4],
    paddingHorizontal: espacio[5],
    paddingTop: espacio[5],
    paddingBottom: espacio[4],
    borderRadius: radio.etiqueta,
    backgroundColor: '#FDF6E3',
    borderWidth: 1,
    borderColor: 'rgba(122, 81, 18, 0.25)',
    shadowColor: '#2A2421',
    shadowOffset: { width: 3, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 0,
    elevation: 1,
  },
  cinta: { position: 'absolute', top: -8, left: '42%', width: 64, height: 16, backgroundColor: 'rgba(232, 192, 120, 0.75)', borderRadius: 2 },
  resumenTitulo: { color: color.aviso, marginBottom: 4 },
  resumenTexto: { fontSize: 18, lineHeight: 28, color: color.tinta, fontFamily: poppinsWeight('400') },
  resumenFuerte: { fontFamily: poppinsWeight('700') },
});
