import React from 'react';
import { View } from 'react-native';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { color } from '../theme/tokens';

// Lápiz de papel recortado para los botones «Editar» (reemplaza al pencil-outline de Ionicons, que a 18 px era un
// trazo finito difícil de ver). Mismo lenguaje que `Ilustracion`: capas planas con canto blanco y sombra de papel
// corrida, sin contornos negros. El cuerpo terracota (5:1 sobre cartulina) y la mina en tinta lo hacen legible
// sobre cartulina, arena y el amarillo del post-it.
// Es decorativo: el botón que lo contiene lleva el accessibilityLabel («Editar …»).
//
//   <IconoEditar size={20} />
const SOMBRA = '#E4D6C6';
const MADERA = '#F3D9B5';
const CANTO = { stroke: '#FFFFFF', strokeWidth: 1.2, strokeLinejoin: 'round' };

// El lápiz se dibuja parado (goma arriba, punta abajo) y se gira 45° alrededor del centro.
function Lapiz({ sombra = false }) {
  const f = (c) => (sombra ? SOMBRA : c);
  const canto = sombra ? { stroke: 'none' } : CANTO;
  return (
    <G transform="rotate(45 12 12)">
      {/* Goma */}
      <Path d="M7.5 5.5 V3 A2.5 2.5 0 0 1 10 0.5 H14 A2.5 2.5 0 0 1 16.5 3 V5.5 Z" fill={f(color.rosa)} {...canto} />
      {/* Virola */}
      <Rect x={7.5} y={5.5} width={9} height={2.6} fill={f(color.mostaza)} {...canto} />
      {/* Cuerpo, con una franja más oscura: la cara del lápiz que queda a la sombra */}
      <Rect x={7.5} y={8.1} width={9} height={8.4} fill={f(color.terracota)} {...canto} />
      {!sombra && <Rect x={13.2} y={8.7} width={2.6} height={7.2} fill={color.terracotaHover} />}
      {/* Madera tajada y mina */}
      <Path d="M7.5 16.5 H16.5 L12 23.5 Z" fill={f(MADERA)} {...canto} />
      {!sombra && <Path d="M10.2 20.7 H13.8 L12 23.5 Z" fill={color.tinta} />}
    </G>
  );
}

export default function IconoEditar({ size = 20, style }) {
  return (
    <View
      style={[{ width: size, height: size }, style]}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <G transform="translate(1 1.3)">
          <Lapiz sombra />
        </G>
        <Lapiz />
      </Svg>
    </View>
  );
}
