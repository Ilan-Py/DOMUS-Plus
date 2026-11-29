import React, { useEffect, useRef } from 'react';
import { Animated, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import useReducedMotion from '../hooks/useReducedMotion';
import { poppinsWeight } from '../theme/typography';
import { color, radio } from '../theme/tokens';

// Estado de una marca ya hecha («✓ Dada 08:12 · Mónica» / «✕ No se dio · Mónica») como un sello de goma: borde
// sólido y fondo pálido, sin forma de botón, para que no se confunda con la acción de marcar.
// `animar`: cae como un sello (de grande y girado a su lugar, con un rebote corto) — se usa justo después de marcar,
// para que se vea qué cambió. Con «reducir movimiento» aparece sin animación.
export default function SelloMarca({ texto, omitido = false, animar = false }) {
  const reduceMotion = useReducedMotion();
  const v = useRef(new Animated.Value(animar && !reduceMotion ? 0 : 1)).current;

  useEffect(() => {
    if (!animar || reduceMotion) return;
    v.setValue(0);
    Animated.spring(v, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }).start();
  }, [animar, reduceMotion, v]);

  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] });
  const rotate = v.interpolate({ inputRange: [0, 1], outputRange: ['-14deg', '-2deg'] });
  const opacity = v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] });
  const tono = omitido ? TONOS.omitido : TONOS.dada;

  return (
    <Animated.View
      style={[estilos.sello, { borderColor: tono.borde, backgroundColor: tono.fondo, opacity, transform: [{ scale }, { rotate }] }]}
      accessibilityRole="text"
      accessibilityLabel={texto}
    >
      <Ionicons name={omitido ? 'close' : 'checkmark'} size={16} color={tono.texto} />
      <Text style={[estilos.texto, { color: tono.texto }]}>{texto}</Text>
    </Animated.View>
  );
}

const TONOS = {
  dada: { texto: color.salviaTexto, fondo: color.salviaPalido, borde: color.salvia }, // 6.32:1
  omitido: { texto: '#5C554C', fondo: '#F1ECE4', borde: '#8A8175' },
};

const estilos = StyleSheet.create({
  sello: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radio.etiqueta,
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  texto: { fontSize: 14, fontFamily: poppinsWeight('600') },
});
