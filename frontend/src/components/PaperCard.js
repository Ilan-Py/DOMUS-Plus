import React from 'react';
import { View, Platform, StyleSheet } from 'react-native';
import { papel, SOMBRA_NATIVA } from '../theme/papel';
import { paper } from '../theme/paper';

// Tarjeta de cartulina: sin borde, radio 16, sombra de papel apilado (nivel 1, 2 o 3) y, al pasar el mouse, se
// levanta 2 px (CSS en theme/paper.js, respeta prefers-reduced-motion).
//
// `hoja`: color ('terracota' | 'salvia' | 'mostaza' | 'rosa' | 'arena') de una segunda hoja con la misma forma y radio
// que la tarjeta, que asoma pareja 6 px por abajo y por la derecha. Sin giro: en una tarjeta ancha 1° alcanza para que
// asome de un solo lado y se lea como un borde mal alineado. **Una sola por pantalla**, en la protagonista (Hoy, la
// agenda del día, la ficha); si la llevan todas, deja de significar algo. El que la usa deja 6 px de margen a la
// derecha y abajo (`wrapperStyle`).
//
//   <PaperCard nivel={2} hoja="terracota" style={{ padding: 24 }} wrapperStyle={{ marginRight: 6, marginBottom: 6 }}>…</PaperCard>
export default function PaperCard({ nivel = 1, hoja, style, wrapperStyle, children, ...rest }) {
  const color = hoja ? papel.hoja[hoja] || hoja : null;
  // Con hoja, la hoja es el papel apilado: la tarjeta lleva sólo la sombra de contacto (nivel 1) para que la hoja se
  // vea. Una sola señal de apilado por tarjeta.
  const nivelEfectivo = color ? 1 : nivel;
  const card = (
    <View
      {...paper('papel', `p${nivelEfectivo}`)}
      style={[styles.card, Platform.OS !== 'web' && SOMBRA_NATIVA[nivelEfectivo], style]}
      {...rest}
    >
      {children}
    </View>
  );
  if (!color) return wrapperStyle ? <View style={wrapperStyle}>{card}</View> : card;
  return (
    <View style={[styles.wrap, wrapperStyle]}>
      <View
        pointerEvents="none"
        style={[styles.hoja, { backgroundColor: color }]}
      />
      {card}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  card: {
    position: 'relative',
    backgroundColor: papel.cartulina,
    borderRadius: papel.radio,
    borderWidth: 0,
  },
  // Misma caja que la tarjeta, corrida 6 px en diagonal: asoma igual abajo y a la derecha.
  hoja: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    borderRadius: papel.radio,
  },
});
