import React from 'react';
import { Image, Platform, StyleSheet } from 'react-native';

// Textura de cartulina (grano y fibras) que se repite encima del color de un banner o de un estado vacío. Es un PNG
// de 256 px sin costura (assets/textura-cartulina.png, 19 KB, generado con scripts/generar-textura-papel.js) y va con
// opacidad baja: se nota de cerca, no compite con el texto. Igual en web y en el celular.
//
// Reglas: sólo en superficies decorativas (cabeceras, estados vacíos, la loma del banner); nunca detrás de datos de
// salud, listas, formularios ni la ficha de emergencia. No intercepta toques y el lector de pantalla la ignora. Con
// «más contraste» del sistema no se muestra.
//
//   <View style={{ backgroundColor: color.arena, overflow: 'hidden' }}>
//     <TexturaPapel />
//     …contenido…
//   </View>
const TEXTURA = require('../../assets/textura-cartulina.png');

function pideMasContraste() {
  return Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-contrast: more)').matches;
}

export default function TexturaPapel({ opacidad = 0.6, style }) {
  if (pideMasContraste()) return null;
  return (
    <Image
      source={TEXTURA}
      resizeMode="repeat"
      pointerEvents="none"
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity: opacidad, width: '100%', height: '100%' }, style]}
    />
  );
}
