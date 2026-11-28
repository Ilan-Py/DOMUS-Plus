import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getList } from '../api/client';
import PaperCard from './PaperCard';
import PressScale from './PressScale';
import { colors } from '../theme/colors';
import { poppinsWeight, SERIF_BOLD } from '../theme/typography';
import { color, texto, espacio, radio, tactil } from '../theme/tokens';

// Primeros pasos (después del asistente de bienvenida), en Familia. Con los nombres que se cargaron:
//   «Completá la ficha de Nélida» · «¿Bruno ya tiene sus vacunas?» · «Agregá tu primera medicación» · «Invitá a alguien»
// Cada paso se tilda solo cuando se cumple. Se puede descartar (queda guardado en el dispositivo, por familia) y
// desaparece cuando está todo hecho.
//
// Compacto para no empujar «Hoy» abajo del pliegue: una barra de progreso de papel («1 de 4 listos»), el próximo paso
// destacado y «Ver todos» para desplegar la lista. Sin hoja de color: la hoja es sólo de la tarjeta protagonista (Hoy).
const clave = (grupoId) => `domus_primeros_pasos_oculto:${grupoId}`;

export default function PrimerosPasos({ grupoId, integrantes, mascotas, avisos, vacunas, navigation }) {
  const [oculto, setOculto] = useState(true);
  const [abierto, setAbierto] = useState(false);
  const [personasConAcceso, setPersonasConAcceso] = useState(null);

  useEffect(() => {
    if (!grupoId) return;
    AsyncStorage.getItem(clave(grupoId)).then((v) => setOculto(v === '1')).catch(() => setOculto(false));
    getList('/api/familia/grupo/miembros').then((m) => setPersonasConAcceso(m.length)).catch(() => setPersonasConAcceso(null));
  }, [grupoId]);

  const fichaIncompleta = integrantes.find((i) => !i.tipo_sangre || !i.alergias);
  const mascotaSinVacunas = mascotas.find((m) => !vacunas.some((v) => v.duenoClase === 'mascota' && v.duenoId === m.id));
  const hayMedicacion = (avisos || []).some((a) => a.tipo === 'medicacion');

  const pasos = [
    fichaIncompleta
      ? { clave: 'ficha', hecho: false, texto: `Completá la ficha de ${fichaIncompleta.nombre}`, ir: () => navigation.navigate('Emergency', { id: fichaIncompleta.id, nombre: `${fichaIncompleta.nombre} ${fichaIncompleta.apellido}` }) }
      : integrantes.length
        ? { clave: 'ficha', hecho: true, texto: 'Fichas de emergencia completas' }
        : null,
    mascotaSinVacunas
      ? { clave: 'vacunas', hecho: false, texto: `¿${mascotaSinVacunas.nombre} ya tiene sus vacunas?`, ir: () => navigation.navigate('ProfileDetail', { id: mascotaSinVacunas.id, tipo: 'mascota', nombre: mascotaSinVacunas.nombre, member: mascotaSinVacunas }) }
      : null,
    {
      clave: 'medicacion',
      hecho: hayMedicacion,
      texto: hayMedicacion ? 'Ya hay medicación programada' : 'Agregá tu primera medicación',
      ir: () => navigation.navigate('Calendario', { screen: 'AddReminder', params: { tipo: 'medicacion' } }),
    },
    personasConAcceso === null
      ? null
      : { clave: 'invitar', hecho: personasConAcceso > 1, texto: personasConAcceso > 1 ? 'Ya invitaste a alguien' : 'Invitá a alguien', ir: () => navigation.navigate('Cuenta') },
  ].filter(Boolean);

  const listos = pasos.filter((p) => p.hecho).length;
  const proximo = pasos.find((p) => !p.hecho);
  if (oculto || !pasos.length || !proximo) return null;

  function descartar() {
    setOculto(true);
    AsyncStorage.setItem(clave(grupoId), '1').catch(() => {});
  }

  const porcentaje = Math.round((100 * listos) / pasos.length);

  return (
    <PaperCard nivel={1} style={styles.card}>
      <View style={styles.cab}>
        <Text style={styles.titulo} accessibilityRole="header">Primeros pasos</Text>
        <PressScale contentStyle={styles.cerrar} onPress={descartar} accessibilityLabel="Ocultar los primeros pasos">
          <Ionicons name="close" size={20} color={colors.textBody} />
        </PressScale>
      </View>

      {/* Barra de papel: la pista es arena y lo hecho es una tira salvia con su sombra corrida. */}
      <View style={styles.progreso}>
        <View
          style={styles.pista}
          accessibilityRole="progressbar"
          accessibilityLabel={`${listos} de ${pasos.length} listos`}
          accessibilityValue={{ min: 0, max: pasos.length, now: listos }}
        >
          {listos > 0 && <View style={[styles.relleno, { width: `${porcentaje}%` }]} />}
        </View>
        <Text style={styles.cuenta}>{`${listos} de ${pasos.length} listos`}</Text>
      </View>

      <PressScale contentStyle={styles.proximo} onPress={proximo.ir} accessibilityRole="button" accessibilityLabel={`Próximo paso: ${proximo.texto}`}>
        <View style={styles.flex}>
          <Text style={[texto.sobretitulo, styles.proximoEtiqueta]}>PRÓXIMO PASO</Text>
          <Text style={styles.proximoTexto}>{proximo.texto}</Text>
        </View>
        <Ionicons name="arrow-forward" size={20} color={color.terracotaTexto} />
      </PressScale>

      {abierto &&
        pasos
          .filter((p) => p !== proximo)
          .map((p) => (
            <PressScale
              key={p.clave}
              contentStyle={styles.paso}
              onPress={p.hecho ? undefined : p.ir}
              disabled={p.hecho}
              accessibilityRole={p.hecho ? undefined : 'button'}
              accessibilityLabel={`${p.texto}${p.hecho ? ', hecho' : ''}`}
            >
              <View style={[styles.check, p.hecho && styles.checkHecho]}>{p.hecho && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}</View>
              <Text style={[styles.pasoTexto, p.hecho && styles.pasoHecho]}>{p.texto}</Text>
              {!p.hecho && <Ionicons name="chevron-forward" size={18} color={colors.accentStrong} />}
            </PressScale>
          ))}

      {pasos.length > 1 && (
        <PressScale
          contentStyle={styles.verTodos}
          onPress={() => setAbierto((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: abierto }}
          accessibilityLabel={abierto ? 'Ocultar los otros pasos' : `Ver los ${pasos.length} pasos`}
        >
          <Text style={styles.verTodosTexto}>{abierto ? 'Ver menos' : `Ver los ${pasos.length} pasos`}</Text>
          <Ionicons name={abierto ? 'chevron-up' : 'chevron-down'} size={16} color={color.terracotaTexto} />
        </PressScale>
      )}
    </PaperCard>
  );
}

const styles = StyleSheet.create({
  card: { paddingHorizontal: espacio[5], paddingVertical: espacio[4], gap: espacio[2] },
  flex: { flex: 1, minWidth: 0 },
  cab: { flexDirection: 'row', alignItems: 'center', gap: espacio[2] },
  titulo: { flex: 1, fontSize: 18, lineHeight: 24, fontFamily: SERIF_BOLD, color: colors.ink },
  cerrar: { width: tactil.minimo, height: tactil.minimo, alignItems: 'center', justifyContent: 'center', marginRight: -espacio[3] },
  progreso: { flexDirection: 'row', alignItems: 'center', gap: espacio[3] },
  pista: { flex: 1, height: 12, borderRadius: 6, backgroundColor: color.arena, overflow: 'hidden' },
  // Tira de papel: borde inferior un poco más oscuro, como el canto de una hoja apoyada.
  relleno: { height: 12, borderRadius: 6, backgroundColor: color.salvia, borderBottomWidth: 3, borderBottomColor: '#3B5A4C' },
  cuenta: { ...texto.meta, fontFamily: poppinsWeight('600'), color: color.texto, fontVariant: ['tabular-nums'] },
  proximo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: espacio[3],
    minHeight: tactil.comodo,
    paddingHorizontal: espacio[4],
    paddingVertical: espacio[2],
    borderRadius: radio.control,
    backgroundColor: color.terracotaPalido,
  },
  proximoEtiqueta: { color: color.terracotaTexto },
  proximoTexto: { fontSize: 16, lineHeight: 22, fontFamily: poppinsWeight('600'), color: color.tinta },
  paso: { flexDirection: 'row', alignItems: 'center', gap: espacio[3], minHeight: tactil.minimo, paddingHorizontal: espacio[1] },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: 'rgba(42,36,33,0.25)', alignItems: 'center', justifyContent: 'center' },
  checkHecho: { backgroundColor: color.salvia, borderColor: color.salvia },
  pasoTexto: { flex: 1, fontSize: 15, lineHeight: 22, fontFamily: poppinsWeight('600'), color: colors.ink },
  pasoHecho: { color: '#6B6357', textDecorationLine: 'line-through', fontFamily: poppinsWeight('400') },
  verTodos: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: espacio[1], minHeight: tactil.minimo },
  verTodosTexto: { fontSize: 14, fontFamily: poppinsWeight('600'), color: color.terracotaTexto },
});
