import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import BordeTijera from './BordeTijera';
import TexturaPapel from './TexturaPapel';
import { color, texto, espacio, radio } from '../theme/tokens';

// Cabecera de papel recortado: título serif, bajada, contenido (stats, acciones) y una ilustración chica a la
// derecha. El canto de abajo está cortado a tijera y debajo asoma una segunda capa, un poco más oscura y corrida: dos
// papeles superpuestos. Es la única pieza «decorativa grande» de cada pantalla; adentro no van datos de salud.
//
//   <PaperBanner titulo="Familia Argento" bajada="5 integrantes · 3 mascotas" ilustracion={<Ilustracion nombre="familia" />}>
//     <StatChip … />
//   </PaperBanner>
const TONOS = {
  arena: { papel: color.arena, capa: '#E4D6C6' },
  terracota: { papel: '#F6E1D8', capa: '#E3A28C' },
  salvia: { papel: '#E3ECE6', capa: '#A7C2B3' },
};

// `apoyada` (con `tamanoIlustracion`, el mismo `size` que se le pasó a la ilustración): la ilustración va abajo a la
// derecha, parada sobre una loma de papel del color de la capa de atrás, encima del canto recortado. Pensado para
// pantallas anchas; en el celular queda chica arriba a la derecha.
const ALTO_LOMA = 34;

export default function PaperBanner({ titulo, bajada, ilustracion, apoyada = false, tamanoIlustracion = 112, tono = 'arena', compacto = false, children, style }) {
  const t = TONOS[tono] || TONOS.arena;
  const conLoma = apoyada && !!ilustracion;
  const anchoLoma = Math.round(tamanoIlustracion * 1.9);
  // La base de las ilustraciones (viewBox 120) está en y≈100: se apoya un poco adentro de la loma.
  const altoEscena = Math.round(tamanoIlustracion * (100 / 120) + ALTO_LOMA * 0.55);
  return (
    <View style={[estilos.raiz, style]}>
      <View style={[estilos.papel, { backgroundColor: t.papel }, compacto && estilos.papelCompacto, conLoma && { paddingRight: anchoLoma + espacio[6] }]}>
        {/* Fibra de cartulina: sólo se nota de cerca. */}
        <TexturaPapel />
        <View style={estilos.cabecera}>
          <View style={estilos.textos}>
            <Text style={[texto.pantalla, estilos.titulo]} accessibilityRole="header" aria-level={1}>
              {titulo}
            </Text>
            {!!bajada && <Text style={[texto.cuerpoChico, estilos.bajada]}>{bajada}</Text>}
          </View>
          {!!ilustracion && !conLoma && (
            <View style={estilos.ilustracion} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {ilustracion}
            </View>
          )}
        </View>
        {!!children && <View style={estilos.contenido}>{children}</View>}
      </View>
      {/* Dos cantos: la capa de atrás (más oscura, 4 px más abajo) y el papel de adelante. */}
      <View style={estilos.cantos}>
        <BordeTijera color={t.capa} alto={14} semilla={7} style={estilos.cantoCapa} />
        <BordeTijera color={t.papel} alto={10} semilla={3} style={estilos.cantoPapel} />
      </View>
      {conLoma && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[estilos.escena, { width: anchoLoma, height: altoEscena }]}
        >
          {/* Loma: sombra de papel corrida (como en las ilustraciones) y encima la loma del color de la capa. */}
          <Svg width={anchoLoma} height={ALTO_LOMA} viewBox="0 0 100 34" preserveAspectRatio="none" style={estilos.loma}>
            <Path d="M2 34 C 16 10, 34 3, 52 3 C 70 3, 86 12, 100 34 Z" fill="rgba(42, 36, 33, 0.10)" />
            <Path d="M0 34 C 14 8, 32 0, 50 0 C 68 0, 86 8, 98 34 Z" fill={t.capa} />
          </Svg>
          <View style={[estilos.dibujo, { left: (anchoLoma - tamanoIlustracion) / 2 }]}>{ilustracion}</View>
        </View>
      )}
    </View>
  );
}

const estilos = StyleSheet.create({
  raiz: { position: 'relative', marginBottom: espacio[2] },
  papel: {
    position: 'relative',
    overflow: 'hidden',
    borderTopLeftRadius: radio.tarjeta,
    borderTopRightRadius: radio.tarjeta,
    paddingHorizontal: espacio[6],
    paddingTop: espacio[6],
    paddingBottom: espacio[4],
    gap: espacio[4],
  },
  papelCompacto: { paddingTop: espacio[4], paddingBottom: espacio[3], gap: espacio[3] },
  cabecera: { flexDirection: 'row', alignItems: 'flex-start', gap: espacio[4] },
  textos: { flex: 1, minWidth: 0, gap: espacio[1] },
  titulo: { color: color.tinta },
  bajada: { color: color.texto },
  ilustracion: { marginTop: -espacio[2] },
  contenido: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: espacio[2] },
  cantos: { position: 'relative', height: 14 },
  cantoCapa: { position: 'absolute', top: 0, left: 0, right: 0 },
  cantoPapel: { position: 'absolute', top: 0, left: 0, right: 0 },
  escena: { position: 'absolute', right: espacio[6], bottom: 0 },
  loma: { position: 'absolute', left: 0, bottom: 0 },
  dibujo: { position: 'absolute', top: 0 },
});
