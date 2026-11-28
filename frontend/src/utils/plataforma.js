import { Linking, Platform } from 'react-native';

// Escritorio = web con puntero fino (mouse). Ahí no se puede llamar por teléfono desde el navegador y el autofoco no
// abre ningún teclado en pantalla; en el celular (y en la web con dedo) sí.
export function esEscritorio() {
  return Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches;
}

// Props para que un PressScale sea un enlace de verdad: en web, un <a href> (Ctrl+clic, clic del medio, «copiar
// dirección»); en el celular, onPress con Linking. Uso: <PressScale {...propsDeEnlace(url)} …>
export function propsDeEnlace(url, { nuevaPestana = false } = {}) {
  if (Platform.OS !== 'web') return { accessibilityRole: 'link', onPress: () => Linking.openURL(url) };
  return {
    href: url,
    accessibilityRole: 'link',
    ...(nuevaPestana ? { hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : null),
  };
}
