import React, { useCallback, useEffect, useRef, useState } from 'react';
import useColumnInset from '../hooks/useColumnInset';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Linking,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Share,
  useWindowDimensions,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { colors } from '../theme/colors';
import { poppinsWeight, SERIF_BOLD } from '../theme/typography';
import { color, espacio, radio, tactil } from '../theme/tokens';
import api, { getList } from '../api/client';
import { useFamily } from '../context/FamilyContext';
import EntityAvatar from '../components/EntityAvatar';
import BordeTijera from '../components/BordeTijera';
import { mostrarToast } from '../components/ToastHost';
import { formatearTelefono, enlaceWhatsApp, digitosTelefono } from '../utils/displayFormat';
import { layout } from '../theme/spacing';
import PressScale from '../components/PressScale';
import PrimaryButton from '../components/PrimaryButton';
import FormField from '../components/FormField';
import ErrorBanner from '../components/ErrorBanner';
import EmptyState from '../components/EmptyState';
import { SkeletonFilas } from '../components/Skeleton';
import FadeSlideIn from '../components/FadeSlideIn';
import FadeOutRow, { EXIT_DURATION } from '../components/FadeOutRow';
import { confirmarDestructivo, elegirTarjetas } from '../utils/confirm';
import OptionPicker from '../components/OptionPicker';
import { Chip, FilaChips, Etiqueta, IconoDeco } from '../components/CamposAviso';
import { esEscritorio, propsDeEnlace } from '../utils/plataforma';
import { useUnsavedChangesGuard } from '../hooks/useUnsavedChangesGuard';
import useFirstErrorFocus from '../hooks/useFirstErrorFocus';
import { guardarCache, leerCache, esErrorDeRed, textoGuardadoEn } from '../utils/cacheLocal';
import { edadDe, plural } from '../utils/formato';
import { tomaActual } from '../utils/tomaActual';
import {
  GRUPOS_SANGUINEOS, ALERGIAS_FRECUENTES, CONDICIONES_FRECUENTES, DISPOSITIVOS_FRECUENTES,
  listaDe, agruparAlergias, fechaDMA, textoDeFicha, htmlTarjeta,
} from '../utils/fichaEmergencia';

// Ficha de emergencia. La puede leer un médico, un paramédico o un vecino con la persona descompensada: la claridad
// le gana al encanto. El papel va sólo en la cabecera; el cuerpo es blanco, con texto casi negro y bordes sólidos.
//  - Alergias agrupadas (medicamentos primero) y las graves con ícono, negrita y borde rojo.
//  - «Toma actualmente» sale sola de la medicación del Calendario (una sola fuente de verdad).
//  - Contacto principal grande y arriba; en escritorio «Llamar» copia el número.
//  - «Pantalla completa»: sólo lo crítico, letra enorme, funciona sin conexión con la ficha guardada.
const TINTA = '#1A1411'; // 18:1 sobre blanco
const TEXTO = '#3F3631'; // 11.8:1
const SUAVE = '#5E554F'; // 7.4:1
const ROJO = '#A6291B'; // 7.0:1 sobre blanco
const LINEA = 'rgba(26, 20, 17, 0.18)';


export default function EmergencyScreen({ navigation, route }) {
  const inset = useColumnInset();
  const { id, nombre: nombreParam } = route.params;
  const { integrantes, refresh, desdeCache } = useFamily();
  const integrante = integrantes.find((i) => i.id === id);
  const nombre = integrante ? `${integrante.nombre} ${integrante.apellido}` : nombreParam || '';
  const corto = integrante?.nombre || nombre.split(' ')[0];
  const { width } = useWindowDimensions();
  const ancho = width >= 768;
  const escritorio = esEscritorio();

  const [editando, setEditando] = useState(false);
  const [error, setError] = useState('');
  const [pantallaCompleta, setPantallaCompleta] = useState(false);

  // Contactos (con copia local para abrir la ficha sin conexión, EME-01).
  const [contactos, setContactos] = useState([]);
  const [loadingContactos, setLoadingContactos] = useState(true);
  const [contactosDesdeCache, setContactosDesdeCache] = useState(null);
  const fetchContactos = useCallback(async () => {
    try {
      const datos = await getList(`/api/familia/integrantes/${id}/contactos-emergencia`);
      setContactos(datos);
      setContactosDesdeCache(null);
      guardarCache(`contactos:${id}`, datos);
    } catch (err) {
      const copia = esErrorDeRed(err) ? await leerCache(`contactos:${id}`) : null;
      if (copia) {
        setContactos(copia.datos || []);
        setContactosDesdeCache(copia.guardadoEn);
      } else setError(err.mensaje);
    } finally {
      setLoadingContactos(false);
    }
  }, [id]);
  useEffect(() => { fetchContactos(); }, [fetchContactos]);

  // «Toma actualmente» (del Calendario + tratamientos vigentes sin tomas) y el último peso. También sin conexión.
  const [toma, setToma] = useState(null);
  const [peso, setPeso] = useState(null);
  const fetchClinico = useCallback(async () => {
    try {
      const [recordatorios, tratamientos, pesos] = await Promise.all([
        getList('/api/recordatorios'),
        getList('/api/salud/tratamientos', { params: { integrante_id: id } }),
        getList('/api/salud/pesos', { params: { integrante_id: id } }).catch(() => []),
      ]);
      const datos = { toma: tomaActual(recordatorios, id, tratamientos), peso: pesos.length ? pesos[pesos.length - 1].kg : null };
      setToma(datos.toma);
      setPeso(datos.peso);
      guardarCache(`clinico:${id}`, datos);
    } catch (err) {
      const copia = esErrorDeRed(err) ? await leerCache(`clinico:${id}`) : null;
      setToma(copia?.datos?.toma || []);
      setPeso(copia?.datos?.peso ?? null);
    }
  }, [id]);
  useEffect(() => { fetchClinico(); }, [fetchClinico]);

  const edad = edadDe(integrante?.fecha_nacimiento);
  const i = integrante || {};
  const grupos = agruparAlergias(i.alergias, i.alergias_graves);
  const hayGraves = grupos.some((g) => g.items.some((a) => a.grave));
  const datosParaCompartir = { nombre, edad, integrante: i, toma, contactos, peso };

  // ---------------- llamar ----------------
  // Props del botón «Llamar»: en el celular es un enlace tel: de verdad; en escritorio copia el número.
  function propsLlamar(c) {
    if (!escritorio) return propsDeEnlace(`tel:${String(c.telefono).replace(/[^\d+]/g, '')}`);
    return {
      onPress: async () => {
        await Clipboard.setStringAsync(formatearTelefono(c.telefono));
        mostrarToast(`Número de ${c.nombre} copiado: ${formatearTelefono(c.telefono)}`);
      },
    };
  }

  // ---------------- compartir ----------------
  function compartir() {
    elegirTarjetas(
      'Compartir la ficha',
      [
        { label: 'WhatsApp', hint: 'Manda el texto de la ficha', icon: 'logo-whatsapp', bg: '#E3F1E6', fg: '#2F6B3A', value: 'whatsapp' },
        { label: 'Copiar el texto', hint: 'Para pegarlo en un mensaje o en notas', icon: 'copy-outline', bg: color.arena, fg: TINTA, value: 'copiar' },
        { label: 'Tarjeta para la billetera', hint: Platform.OS === 'web' ? 'Imprimila o guardala como PDF' : 'Mandala o guardala', icon: 'card-outline', bg: '#FAECE7', fg: ROJO, value: 'tarjeta' },
      ],
      async (que) => {
        const texto = textoDeFicha(datosParaCompartir);
        if (que === 'whatsapp') Linking.openURL(`https://wa.me/?text=${encodeURIComponent(texto)}`);
        if (que === 'copiar') {
          await Clipboard.setStringAsync(texto);
          mostrarToast('Ficha copiada. Pegala en un mensaje.');
        }
        if (que === 'tarjeta') {
          if (Platform.OS === 'web') {
            const ventana = window.open('', '_blank');
            if (!ventana) {
              mostrarToast('El navegador bloqueó la ventana. Permití las ventanas emergentes y probá de nuevo.', 'error');
              return;
            }
            ventana.document.write(htmlTarjeta(datosParaCompartir));
            ventana.document.close();
          } else {
            Share.share({ title: `Ficha de emergencia de ${nombre}`, message: texto }).catch(() => {});
          }
        }
      }
    );
  }

  function abrirPantallaCompleta() {
    setPantallaCompleta(true);
    if (Platform.OS === 'web') document.documentElement.requestFullscreen?.().catch(() => {});
  }
  function cerrarPantallaCompleta() {
    setPantallaCompleta(false);
    if (Platform.OS === 'web' && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }

  // ---------------- contactos (edición) ----------------
  const [formContacto, setFormContacto] = useState(false); // false | 'nuevo' | id
  const [cNombre, setCNombre] = useState('');
  const [cTelefono, setCTelefono] = useState('');
  const [cRelacion, setCRelacion] = useState('');
  const [guardandoContacto, setGuardandoContacto] = useState(false);
  const [ocupadoId, setOcupadoId] = useState(null);
  const [saliendoId, setSaliendoId] = useState(null);

  function abrirContacto(item) {
    setCNombre(item?.nombre || '');
    setCTelefono(item?.telefono || '');
    setCRelacion(item?.relacion || '');
    setError('');
    setFormContacto(item ? item.id : 'nuevo');
  }
  async function guardarContacto() {
    if (!cNombre.trim() || !cTelefono.trim()) return;
    setGuardandoContacto(true);
    setError('');
    try {
      const payload = { nombre: cNombre.trim(), telefono: cTelefono.trim(), relacion: cRelacion || undefined };
      if (formContacto === 'nuevo') await api.post(`/api/familia/integrantes/${id}/contactos-emergencia`, payload);
      else await api.patch(`/api/familia/contactos-emergencia/${formContacto}`, payload);
      setFormContacto(false);
      await Promise.all([fetchContactos(), refresh()]);
    } catch (err) {
      setError(err.mensaje);
    } finally {
      setGuardandoContacto(false);
    }
  }
  async function hacerPrincipal(item) {
    setOcupadoId(item.id);
    try {
      await api.patch(`/api/familia/contactos-emergencia/${item.id}`, { principal: true });
      await fetchContactos();
      mostrarToast(`${item.nombre} es ahora el contacto principal`);
    } catch (err) {
      mostrarToast(err.mensaje || 'No pudimos cambiar el contacto principal.', 'error');
    } finally {
      setOcupadoId(null);
    }
  }
  function quitarContacto(item) {
    confirmarDestructivo(`¿Quitar a ${item.nombre} de la ficha?`, 'Deja de aparecer en «A quién llamar».', async () => {
      setOcupadoId(item.id);
      try {
        await api.delete(`/api/familia/contactos-emergencia/${item.id}`);
        setSaliendoId(item.id);
        await new Promise((r) => setTimeout(r, EXIT_DURATION));
        await fetchContactos();
      } catch (err) {
        setError(err.mensaje);
      } finally {
        setOcupadoId(null);
        setSaliendoId(null);
      }
    }, `Quitar a ${item.nombre.split(' ')[0]}`);
  }

  const formDeContacto = (
    <View style={estilos.contactoForm}>
      <FormField label="Nombre" value={cNombre} onChangeText={setCNombre} placeholder="Ej. Ana Pérez…" style={estilos.campo} />
      <FormField label="Teléfono" value={cTelefono} onChangeText={setCTelefono} placeholder="Ej. 342 555-1234…" keyboardType="phone-pad" autoComplete="tel" style={estilos.campo} />
      <FormField label="Relación (opcional)" value={cRelacion} onChangeText={setCRelacion} placeholder="Ej. Hija, vecino…" style={estilos.campo} />
      <View style={estilos.acciones}>
        <PrimaryButton title="Guardar" onPress={guardarContacto} loading={guardandoContacto} variant="accent" />
        <PrimaryButton title="Cancelar" onPress={() => setFormContacto(false)} variant="secondary" disabled={guardandoContacto} />
      </View>
    </View>
  );

  // ---------------- render ----------------
  const fechas = [desdeCache, contactosDesdeCache].filter(Boolean);
  const masVieja = fechas.length ? new Date(Math.min(...fechas.map((f) => f.getTime()))) : null;
  const subtitulo = [edad !== null ? plural(edad, 'año') : null, 'Ficha de emergencia'].filter(Boolean).join(' · ');

  return (
    <View style={estilos.raiz}>
      {/* Cabecera: el único lugar con papel. */}
      <View style={estilos.cabeceraWrap}>
        <View style={[estilos.cabecera, { paddingHorizontal: 20 + inset }]}>
          <PressScale contentStyle={estilos.volver} onPress={() => navigation.goBack()} accessibilityLabel="Volver">
            <IconoDeco name="arrow-back" size={20} color={TEXTO} />
            <Text style={estilos.volverTexto}>Volver</Text>
          </PressScale>
          <View style={estilos.cabeceraFila}>
            {/* Foto o iniciales: ayudan a que un tercero identifique a la persona (nunca un dibujo). */}
            <EntityAvatar avatarId={null} type="person" name={i.nombre || nombre} apellido={i.apellido} fotoUrl={i.foto_url} size={ancho ? 72 : 56} />
            <View style={estilos.flex}>
              <Text style={estilos.nombre} accessibilityRole="header" numberOfLines={2}>{nombre}</Text>
              <Text style={estilos.subtitulo}>{subtitulo}</Text>
              <Text style={estilos.actualizada}>
                {i.ficha_actualizada_en ? `Actualizada el ${fechaDMA(i.ficha_actualizada_en)}` : 'Sin fecha de actualización'}
              </Text>
            </View>
          </View>
          {!editando && (
            <View style={estilos.botonesCabecera}>
              <PressScale contentStyle={[estilos.botonCab, estilos.botonCabFuerte]} onPress={abrirPantallaCompleta} accessibilityLabel="Mostrar la ficha en pantalla completa">
                <IconoDeco name="expand-outline" size={20} color="#FFFFFF" />
                <Text style={[estilos.botonCabTexto, { color: '#FFFFFF' }]}>Pantalla completa</Text>
              </PressScale>
              <PressScale contentStyle={estilos.botonCab} onPress={compartir} accessibilityLabel="Compartir la ficha">
                <IconoDeco name="share-social-outline" size={20} color={TINTA} />
                <Text style={estilos.botonCabTexto}>Compartir</Text>
              </PressScale>
              <PressScale contentStyle={estilos.botonCab} onPress={() => setEditando(true)} accessibilityLabel="Editar ficha">
                <IconoDeco name="pencil-outline" size={20} color={TINTA} />
                <Text style={estilos.botonCabTexto}>Editar ficha</Text>
              </PressScale>
            </View>
          )}
        </View>
        <BordeTijera color={color.arena} alto={12} semilla={5} />
      </View>

      <KeyboardAvoidingView style={estilos.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[estilos.scroll, { paddingHorizontal: 20 + inset }]}>
          {!!masVieja && (
            <ErrorBanner variant="aviso" message={`Sin conexión. Estás viendo la ficha guardada ${textoGuardadoEn(masVieja)}.`} onRetry={() => { refresh(); fetchContactos(); fetchClinico(); }} />
          )}
          {!!error && <ErrorBanner message={error} onDismiss={() => setError('')} />}

          {editando ? (
            <FormularioFicha
              integrante={i}
              id={id}
              peso={peso}
              navigation={navigation}
              onCancelar={() => setEditando(false)}
              onGuardado={async () => {
                await Promise.all([refresh(), fetchClinico()]);
                setEditando(false);
                mostrarToast('Ficha actualizada');
              }}
            />
          ) : (
            <>
              {/* Alergias: lo primero que se lee. */}
              <Seccion titulo="Alergias" alerta={hayGraves}>
                {grupos.length === 0 ? (
                  <Vacio texto="Sin alergias cargadas" accion="Agregar alergias" onPress={() => setEditando(true)} />
                ) : (
                  grupos.map((g) => (
                    <View key={g.clave} style={estilos.grupo}>
                      <Text style={estilos.grupoTitulo}>{g.titulo}</Text>
                      <View style={estilos.alergias}>
                        {g.items.map((a) => (
                          <View key={a.nombre} style={[estilos.alergia, a.grave && estilos.alergiaGrave]} accessibilityLabel={`${a.nombre}${a.grave ? ', alergia grave' : ''}`}>
                            {a.grave && <IconoDeco name="warning" size={18} color={ROJO} />}
                            <Text style={[estilos.alergiaTexto, a.grave && estilos.alergiaTextoGrave]}>{a.nombre}</Text>
                            {a.grave && <Text style={estilos.graveEtiqueta}>GRAVE</Text>}
                          </View>
                        ))}
                      </View>
                    </View>
                  ))
                )}
              </Seccion>

              <View style={[estilos.datos, ancho && estilos.datosFila]}>
                <Dato etiqueta="Grupo sanguíneo" valor={i.tipo_sangre} grande onCompletar={() => setEditando(true)} />
                <Dato etiqueta="Peso aproximado" valor={peso ? `${String(peso).replace('.', ',')} kg` : null} onCompletar={() => setEditando(true)} />
                <Dato etiqueta="Donante de órganos" valor={i.donante === true ? 'Sí' : i.donante === false ? 'No' : null} onCompletar={() => setEditando(true)} />
              </View>

              <View style={[estilos.datos, ancho && estilos.datosFila]}>
                <Lista etiqueta="Condiciones crónicas" items={listaDe(i.condiciones)} />
                <Lista etiqueta="Dispositivos" items={listaDe(i.dispositivos)} />
              </View>

              <Seccion titulo="Toma actualmente" ayuda="Sale de la medicación programada en el Calendario.">
                {toma === null ? (
                  <ActivityIndicator color={TEXTO} />
                ) : toma.length === 0 ? (
                  <Text style={estilos.sinDato}>No hay medicación programada.</Text>
                ) : (
                  toma.map((t) => (
                    <View key={t.clave} style={estilos.toma}>
                      <IconoDeco name="medical" size={18} color={TEXTO} />
                      <Text style={estilos.tomaTexto}>
                        <Text style={estilos.tomaNombre}>{t.nombre}</Text>
                        {t.detalle ? ` · ${t.detalle}` : ''}
                        {t.extra ? <Text style={estilos.tomaExtra}>{` · ${t.extra}`}</Text> : null}
                      </Text>
                    </View>
                  ))
                )}
              </Seccion>

              {!!i.notas_emergencia && (
                <Seccion titulo="Para tener en cuenta">
                  <Text style={estilos.cuerpo}>{i.notas_emergencia}</Text>
                </Seccion>
              )}

              <View style={[estilos.datos, ancho && estilos.datosFila]}>
                <Dato
                  etiqueta="Obra social o prepaga"
                  valor={i.obra_social ? `${i.obra_social}${i.numero_afiliado ? `\nAfiliado ${i.numero_afiliado}` : ''}` : null}
                  onCompletar={() => setEditando(true)}
                />
                <Dato
                  etiqueta="Médico de cabecera"
                  valor={i.medico_cabecera ? `${i.medico_cabecera}${i.medico_telefono ? `\n${formatearTelefono(i.medico_telefono)}` : ''}` : null}
                  onCompletar={() => setEditando(true)}
                  accion={i.medico_telefono ? { texto: escritorio ? 'Copiar número' : 'Llamar', props: propsLlamar({ nombre: i.medico_cabecera, telefono: i.medico_telefono }) } : null}
                />
              </View>
            </>
          )}

          {/* A quién llamar: el principal grande y arriba; los demás numerados. */}
          <View style={estilos.contactosCab}>
            <Text style={estilos.seccionTitulo} accessibilityRole="header">A quién llamar</Text>
          </View>
          {loadingContactos ? (
            <SkeletonFilas filas={2} />
          ) : (
            <>
              {contactos.length === 0 && formContacto !== 'nuevo' && (
                <EmptyState compacto titulo="Todavía no hay a quién llamar" message="Sumá al menos un teléfono para una emergencia." recortes={[{ icon: 'call', tinte: 'terracota' }]} />
              )}
              {contactos.map((c, n) => (
                <FadeSlideIn key={c.id} index={n}>
                  <FadeOutRow exiting={saliendoId === c.id}>
                    {formContacto === c.id ? formDeContacto : (
                      <Contacto
                        contacto={c}
                        prioridad={n + 1}
                        escritorio={escritorio}
                        llamarProps={propsLlamar(c)}
                        editando={editando}
                        ocupado={ocupadoId === c.id}
                        onEditar={() => abrirContacto(c)}
                        onQuitar={() => quitarContacto(c)}
                        onPrincipal={() => hacerPrincipal(c)}
                      />
                    )}
                  </FadeOutRow>
                </FadeSlideIn>
              ))}
              {formContacto === 'nuevo' ? formDeContacto : (editando || contactos.length === 0) && (
                <PressScale contentStyle={estilos.botonSecundario} onPress={() => abrirContacto(null)} accessibilityLabel="Agregar a quién llamar">
                  <IconoDeco name="add" size={20} color={ROJO} />
                  <Text style={estilos.botonSecundarioTexto}>Agregar contacto</Text>
                </PressScale>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <PantallaCompleta
        visible={pantallaCompleta}
        onCerrar={cerrarPantallaCompleta}
        nombre={nombre}
        edad={edad}
        integrante={i}
        grupos={grupos}
        toma={toma || []}
        principal={contactos[0]}
        escritorio={escritorio}
        llamarProps={contactos[0] ? propsLlamar(contactos[0]) : null}
        guardadaEn={masVieja}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Piezas de lectura
// ---------------------------------------------------------------------------
function Seccion({ titulo, ayuda, alerta, children }) {
  return (
    <View style={[estilos.seccion, alerta && estilos.seccionAlerta]}>
      <Text style={estilos.seccionTitulo} accessibilityRole="header">{titulo}</Text>
      {!!ayuda && <Text style={estilos.ayuda}>{ayuda}</Text>}
      <View style={{ gap: espacio[3], marginTop: espacio[2] }}>{children}</View>
    </View>
  );
}

function Dato({ etiqueta, valor, grande, onCompletar, accion }) {
  return (
    <View style={estilos.dato}>
      <Text style={estilos.datoEtiqueta}>{etiqueta}</Text>
      {valor ? (
        <Text style={[estilos.datoValor, grande && estilos.datoGrande]}>{valor}</Text>
      ) : (
        <PressScale contentStyle={estilos.completar} onPress={onCompletar} accessibilityLabel={`Completar ${etiqueta.toLowerCase()}`}>
          <Text style={estilos.sinDato}>Sin cargar</Text>
          <Text style={estilos.completarTexto}>Completar</Text>
        </PressScale>
      )}
      {!!accion && (
        <PressScale contentStyle={estilos.datoAccion} {...accion.props} accessibilityLabel={`${accion.texto}: ${etiqueta}`}>
          <IconoDeco name="call-outline" size={18} color={TINTA} />
          <Text style={estilos.datoAccionTexto}>{accion.texto}</Text>
        </PressScale>
      )}
    </View>
  );
}

function Lista({ etiqueta, items }) {
  return (
    <View style={estilos.dato}>
      <Text style={estilos.datoEtiqueta}>{etiqueta}</Text>
      {items.length ? (
        items.map((t) => (
          <Text key={t} style={estilos.datoValor}>• {t}</Text>
        ))
      ) : (
        <Text style={estilos.sinDato}>Ninguna cargada</Text>
      )}
    </View>
  );
}

function Vacio({ texto, accion, onPress }) {
  return (
    <View style={{ gap: espacio[2] }}>
      <Text style={estilos.sinDato}>{texto}</Text>
      <PressScale contentStyle={estilos.espacioVacio} onPress={onPress} accessibilityLabel={accion}>
        <IconoDeco name="add" size={20} color={ROJO} />
        <Text style={estilos.espacioVacioTexto}>{accion}</Text>
      </PressScale>
    </View>
  );
}

function Contacto({ contacto: c, prioridad, escritorio, llamarProps, editando, ocupado, onEditar, onQuitar, onPrincipal }) {
  const principal = prioridad === 1;
  const quien = `${c.nombre.split(' ')[0]}${c.relacion ? ` (${c.relacion.toLowerCase()})` : ''}`;
  return (
    <View style={[estilos.contacto, principal && estilos.contactoPrincipal]}>
      <View style={estilos.contactoCab}>
        <View style={[estilos.prioridad, principal && estilos.prioridadPrincipal]}>
          <Text style={[estilos.prioridadTexto, principal && { color: '#FFFFFF' }]}>{prioridad}</Text>
        </View>
        <View style={estilos.flex}>
          {principal && <Text style={estilos.principalEtiqueta}>CONTACTO PRINCIPAL</Text>}
          <Text style={[estilos.contactoNombre, principal && estilos.contactoNombrePrincipal]}>
            {c.nombre}{c.relacion ? <Text style={estilos.contactoRelacion}>{`  ·  ${c.relacion}`}</Text> : null}
          </Text>
          <Text style={[estilos.telefono, principal && estilos.telefonoPrincipal]}>{formatearTelefono(c.telefono).replace(/ /g, ' ').replace(/-/g, '‑')}</Text>
        </View>
      </View>
      <View style={estilos.contactoBotones}>
        <PressScale
          style={principal ? estilos.flex : null}
          contentStyle={[estilos.llamar, principal && estilos.llamarPrincipal]}
          {...llamarProps}
          accessibilityLabel={escritorio ? `Copiar el número de ${c.nombre}` : `Llamar a ${quien}`}
        >
          <IconoDeco name={escritorio ? 'copy-outline' : 'call'} size={principal ? 22 : 18} color="#FFFFFF" />
          <Text style={[estilos.llamarTexto, principal && estilos.llamarTextoPrincipal]}>
            {principal ? `${escritorio ? 'Copiar el número de' : 'Llamar a'} ${quien}` : escritorio ? 'Copiar número' : 'Llamar'}
          </Text>
        </PressScale>
        {/* WhatsApp sólo para números de línea (no para el 107 o el 911). */}
        {digitosTelefono(c.telefono).length >= 8 && <PressScale
          contentStyle={[estilos.whatsapp, principal && { minHeight: 56 }]}
          {...propsDeEnlace(enlaceWhatsApp(c.telefono), { nuevaPestana: true })}
          accessibilityLabel={`Escribirle por WhatsApp a ${c.nombre}`}
        >
          <IconoDeco name="logo-whatsapp" size={20} color="#1E5A2A" />
          <Text style={estilos.whatsappTexto}>WhatsApp</Text>
        </PressScale>}
      </View>
      {editando && (
        <View style={estilos.contactoEdicion}>
          {!principal && (
            <PressScale contentStyle={estilos.edicionBoton} onPress={onPrincipal} disabled={ocupado} accessibilityLabel={`Hacer principal a ${c.nombre}`}>
              <IconoDeco name="star-outline" size={18} color={TINTA} />
              <Text style={estilos.edicionTexto}>Hacer principal</Text>
            </PressScale>
          )}
          <PressScale contentStyle={estilos.edicionBoton} onPress={onEditar} accessibilityLabel={`Editar contacto ${c.nombre}`}>
            <IconoDeco name="pencil-outline" size={18} color={TINTA} />
            <Text style={estilos.edicionTexto}>Editar</Text>
          </PressScale>
          <PressScale contentStyle={estilos.edicionBoton} onPress={onQuitar} disabled={ocupado} accessibilityLabel={`Quitar a ${c.nombre} de la ficha`}>
            {ocupado ? <ActivityIndicator size="small" color={ROJO} /> : <IconoDeco name="trash-outline" size={18} color={ROJO} />}
            <Text style={[estilos.edicionTexto, { color: ROJO }]}>Quitar</Text>
          </PressScale>
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Modo emergencia: fondo blanco, letra enorme, sólo lo crítico. Usa lo que ya está cargado (o la copia local).
// ---------------------------------------------------------------------------
function PantallaCompleta({ visible, onCerrar, nombre, edad, integrante: i, grupos, toma, principal, escritorio, llamarProps, guardadaEn }) {
  const alergias = grupos.flatMap((g) => g.items).sort((a, b) => Number(b.grave) - Number(a.grave));
  // Escape cierra (onRequestClose); el scroll no arrastra a la página de atrás.
  return (
    <Modal visible={visible} animationType="none" presentationStyle="fullScreen" onRequestClose={onCerrar} transparent={false}>
      <View style={pc.raiz}>
        <ScrollView contentContainerStyle={pc.scroll} style={Platform.OS === 'web' ? { overscrollBehavior: 'contain' } : null}>
          <View style={pc.cab}>
            <View style={estilos.flex}>
              <Text style={pc.titulo}>FICHA DE EMERGENCIA</Text>
              <Text style={pc.nombre} accessibilityRole="header" aria-level={1}>{nombre}</Text>
              {edad !== null && <Text style={pc.edad}>{plural(edad, 'año')}</Text>}
            </View>
            <PressScale contentStyle={pc.cerrar} onPress={onCerrar} accessibilityLabel="Cerrar la pantalla completa">
              <IconoDeco name="close" size={32} color={TINTA} />
              <Text style={pc.cerrarTexto}>Cerrar</Text>
            </PressScale>
          </View>
          {!!guardadaEn && <Text style={pc.offline}>Sin conexión · ficha guardada {textoGuardadoEn(guardadaEn)}</Text>}

          <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>ALERGIAS</Text>
          {alergias.length ? (
            <View style={pc.alergias}>
              {alergias.map((a) => (
                <View key={a.nombre} style={[pc.alergia, a.grave && pc.alergiaGrave]}>
                  {a.grave && <IconoDeco name="warning" size={32} color={ROJO} />}
                  <Text style={[pc.alergiaTexto, a.grave && { color: ROJO }]}>{a.nombre}{a.grave ? ' — GRAVE' : ''}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={pc.valor}>Sin alergias cargadas</Text>
          )}

          <View style={pc.fila}>
            <View style={pc.celda}>
              <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>GRUPO SANGUÍNEO</Text>
              <Text style={pc.sangre}>{i.tipo_sangre || '—'}</Text>
            </View>
            {!!i.dispositivos && (
              <View style={pc.celda}>
                <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>DISPOSITIVOS</Text>
                <Text style={pc.valor}>{i.dispositivos}</Text>
              </View>
            )}
          </View>

          {!!i.condiciones && (
            <>
              <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>CONDICIONES</Text>
              <Text style={pc.valor}>{i.condiciones}</Text>
            </>
          )}
          {toma.length > 0 && (
            <>
              <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>TOMA</Text>
              {toma.map((t) => (
                <Text key={t.clave} style={pc.valor}>{t.nombre}{t.detalle ? ` · ${t.detalle}` : ''}</Text>
              ))}
            </>
          )}
          {!!i.notas_emergencia && (
            <>
              <Text style={pc.etiqueta} accessibilityRole="header" aria-level={2}>PARA TENER EN CUENTA</Text>
              <Text style={pc.valor}>{i.notas_emergencia}</Text>
            </>
          )}

          {!!principal && (
            <PressScale contentStyle={pc.llamar} {...llamarProps} accessibilityLabel={`${escritorio ? 'Copiar el número de' : 'Llamar a'} ${principal.nombre}`}>
              <IconoDeco name={escritorio ? 'copy-outline' : 'call'} size={32} color="#FFFFFF" />
              <View style={estilos.flex}>
                <Text style={pc.llamarTexto}>
                  {escritorio ? 'Copiar número de' : 'Llamar a'} {principal.nombre}{principal.relacion ? ` (${principal.relacion.toLowerCase()})` : ''}
                </Text>
                <Text style={pc.llamarTelefono}>{formatearTelefono(principal.telefono)}</Text>
              </View>
            </PressScale>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Edición de la ficha (todos los datos médicos). Los contactos se editan en su sección, abajo.
// ---------------------------------------------------------------------------
function FormularioFicha({ integrante: i, id, peso: pesoActual, navigation, onCancelar, onGuardado }) {
  const [alergias, setAlergias] = useState(listaDe(i.alergias));
  const [graves, setGraves] = useState(listaDe(i.alergias_graves));
  const [tipoSangre, setTipoSangre] = useState(i.tipo_sangre || '');
  const [condiciones, setCondiciones] = useState(listaDe(i.condiciones));
  const [dispositivos, setDispositivos] = useState(listaDe(i.dispositivos));
  const [obraSocial, setObraSocial] = useState(i.obra_social || '');
  const [afiliado, setAfiliado] = useState(i.numero_afiliado || '');
  const [medico, setMedico] = useState(i.medico_cabecera || '');
  const [medicoTel, setMedicoTel] = useState(i.medico_telefono || '');
  const [donante, setDonante] = useState(i.donante ?? null);
  const [peso, setPeso] = useState(pesoActual ? String(pesoActual).replace('.', ',') : '');
  const [notas, setNotas] = useState(i.notas_emergencia || '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [errorPeso, setErrorPeso] = useState('');
  const { ref, focusFirst } = useFirstErrorFocus();

  // Cambios sin guardar: «Volver» (y el gesto de atrás) preguntan antes de descartarlos; «Cancelar», también.
  const actual = JSON.stringify([alergias, graves, tipoSangre, condiciones, dispositivos, obraSocial, afiliado, medico, medicoTel, donante, peso, notas]);
  const inicial = useRef(actual).current;
  const hayCambios = actual !== inicial;
  const { allowNextRemove } = useUnsavedChangesGuard(navigation, hayCambios);
  function cancelar() {
    if (!hayCambios) return onCancelar();
    confirmarDestructivo('Descartar cambios', 'Tenés cambios sin guardar en la ficha. Si cancelás ahora se van a perder.', onCancelar, 'Descartar');
  }

  async function guardar() {
    const kgTexto = peso.trim().replace(',', '.');
    const kgNum = Number(kgTexto);
    if (kgTexto && !(kgNum >= 0.5 && kgNum <= 400)) {
      setErrorPeso('Escribí el peso en kilos, entre 0,5 y 400. Por ejemplo: 72 o 64,5.');
      focusFirst([[true, 'peso']]);
      return;
    }
    setErrorPeso('');
    setGuardando(true);
    setError('');
    try {
      await api.patch(`/api/familia/integrantes/${id}/emergencia`, {
        alergias: alergias.length ? alergias.join(', ') : null,
        alergias_graves: graves.filter((g) => alergias.includes(g)).join(', ') || null,
        tipo_sangre: tipoSangre || null,
        notas_emergencia: notas.trim() || null,
        condiciones: condiciones.join(', ') || null,
        dispositivos: dispositivos.join(', ') || null,
        obra_social: obraSocial.trim() || null,
        numero_afiliado: afiliado.trim() || null,
        medico_cabecera: medico.trim() || null,
        medico_telefono: medicoTel.trim() || null,
        donante,
      });
      // El peso vive en el registro de pesos (el mismo del gráfico): si cambió, se suma una medición de hoy.
      const kg = peso.trim().replace(',', '.');
      if (kg && Number(kg) !== Number(pesoActual)) {
        await api.post('/api/salud/pesos', { integrante_id: id, kg });
      }
      allowNextRemove();
      await onGuardado();
    } catch (err) {
      setError(err.mensaje || 'No pudimos guardar la ficha.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <View style={estilos.formulario}>
      <Text style={estilos.seccionTitulo}>Editar ficha</Text>
      <OptionPicker label="Alergias" options={ALERGIAS_FRECUENTES} value={alergias} onChange={setAlergias} multiple otherLabel="Otras" otherFieldLabel="¿Cuáles otras?" otherPlaceholder="Ej. Ibuprofeno, Kiwi (separadas por coma)…" style={estilos.campo} />
      {alergias.length > 0 && (
        <View style={estilos.campo}>
          <Etiqueta ayuda="Las graves se muestran primero, en negrita y con borde rojo.">¿Alguna es grave (anafilaxia)?</Etiqueta>
          <FilaChips etiqueta="Alergias graves" multiple>
            {alergias.map((a) => (
              <Chip
                key={a}
                etiqueta={a}
                multiple
                icono="warning-outline"
                elegido={graves.includes(a)}
                onPress={() => setGraves(graves.includes(a) ? graves.filter((g) => g !== a) : [...graves, a])}
                accessibilityLabel={`${a}: alergia grave`}
              />
            ))}
          </FilaChips>
        </View>
      )}
      <OptionPicker label="Grupo sanguíneo" options={GRUPOS_SANGUINEOS} value={tipoSangre} onChange={setTipoSangre} style={estilos.campo} />
      <OptionPicker label="Condiciones crónicas" options={CONDICIONES_FRECUENTES} value={condiciones} onChange={setCondiciones} multiple otherLabel="Otras" otherFieldLabel="¿Cuáles otras?" otherPlaceholder="Ej. Celiaquía…" style={estilos.campo} />
      <OptionPicker label="Dispositivos" options={DISPOSITIVOS_FRECUENTES} value={dispositivos} onChange={setDispositivos} multiple otherLabel="Otros" otherFieldLabel="¿Cuáles otros?" otherPlaceholder="Ej. Implante coclear…" style={estilos.campo} />
      <View style={estilos.campo}>
        <Etiqueta>Donante de órganos</Etiqueta>
        <FilaChips etiqueta="Donante de órganos">
          <Chip etiqueta="Sí" elegido={donante === true} onPress={() => setDonante(donante === true ? null : true)} />
          <Chip etiqueta="No" elegido={donante === false} onPress={() => setDonante(donante === false ? null : false)} />
        </FilaChips>
      </View>
      <FormField
        inputRef={ref('peso')}
        label="Peso aproximado (kg)"
        value={peso}
        onChangeText={(t) => { setPeso(t.replace(/[^\d.,]/g, '').slice(0, 6)); setErrorPeso(''); }}
        keyboardType="decimal-pad"
        placeholder="Ej. 72…"
        error={errorPeso}
        style={estilos.campo}
      />
      <FormField label="Obra social o prepaga" value={obraSocial} onChangeText={setObraSocial} placeholder="Ej. IAPOS, OSDE…" style={estilos.campo} />
      <FormField label="Número de afiliado" value={afiliado} onChangeText={setAfiliado} placeholder="Ej. 12345678/01…" style={estilos.campo} />
      <FormField label="Médico de cabecera" value={medico} onChangeText={setMedico} placeholder="Ej. Dra. Paz…" style={estilos.campo} />
      <FormField label="Teléfono del médico" value={medicoTel} onChangeText={setMedicoTel} keyboardType="phone-pad" autoComplete="tel" placeholder="Ej. 342 555-1234…" style={estilos.campo} />
      <FormField label="Para tener en cuenta" value={notas} onChangeText={setNotas} placeholder="Usa audífono, no ve bien de noche…" multiline style={estilos.campo} />
      {!!error && <ErrorBanner message={error} onDismiss={() => setError('')} />}
      <View style={estilos.acciones}>
        <PrimaryButton title="Guardar ficha" onPress={guardar} loading={guardando} variant="accent" />
        <PrimaryButton title="Cancelar" onPress={cancelar} variant="secondary" disabled={guardando} />
      </View>
      <Text style={estilos.ayuda}>Los contactos se editan abajo, en «A quién llamar».</Text>
    </View>
  );
}

const estilos = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: '#FFFFFF' },
  flex: { flex: 1, minWidth: 0 },
  cabeceraWrap: { backgroundColor: '#FFFFFF' },
  cabecera: { paddingTop: layout.screenTopPadding, paddingBottom: espacio[4], backgroundColor: color.arena, gap: espacio[3] },
  volver: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 8, minHeight: 44, paddingRight: 12 },
  volverTexto: { fontSize: 15, fontFamily: poppinsWeight('500'), color: TEXTO },
  cabeceraFila: { flexDirection: 'row', alignItems: 'center', gap: espacio[4] },
  nombre: { fontSize: 30, lineHeight: 38, fontFamily: SERIF_BOLD, color: TINTA },
  // Gris tinta: el rojo queda reservado para lo crítico (alergias graves).
  subtitulo: { fontSize: 16, lineHeight: 22, fontFamily: poppinsWeight('600'), color: TEXTO },
  actualizada: { fontSize: 14, lineHeight: 20, color: SUAVE },
  botonesCabecera: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio[2] },
  botonCab: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: tactil.comodo, paddingHorizontal: espacio[4], borderRadius: radio.control, borderWidth: 1.5, borderColor: 'rgba(26, 20, 17, 0.35)', backgroundColor: '#FFFFFF' },
  botonCabFuerte: { backgroundColor: TINTA, borderColor: TINTA },
  botonCabTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: TINTA },
  scroll: { paddingTop: espacio[4], paddingBottom: 112, gap: espacio[5] },

  seccion: { borderWidth: 1.5, borderColor: LINEA, borderRadius: radio.tarjeta, padding: espacio[4], backgroundColor: '#FFFFFF' },
  seccionAlerta: { borderColor: ROJO, borderWidth: 2 },
  seccionTitulo: { fontSize: 22, lineHeight: 30, fontFamily: SERIF_BOLD, color: TINTA },
  ayuda: { fontSize: 14, lineHeight: 20, color: SUAVE },
  grupo: { gap: espacio[2] },
  grupoTitulo: { fontSize: 13, lineHeight: 18, letterSpacing: 0.5, fontFamily: poppinsWeight('700'), color: TEXTO, textTransform: 'uppercase' },
  alergias: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio[2] },
  alergia: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: espacio[3], borderRadius: radio.etiqueta, borderWidth: 1.5, borderColor: 'rgba(26, 20, 17, 0.3)', backgroundColor: '#F2F0ED' },
  alergiaGrave: { borderColor: ROJO, borderWidth: 2.5, backgroundColor: '#FFFFFF' },
  alergiaTexto: { fontSize: 17, lineHeight: 24, fontFamily: poppinsWeight('600'), color: TINTA },
  alergiaTextoGrave: { fontFamily: poppinsWeight('700'), color: ROJO },
  graveEtiqueta: { fontSize: 12, letterSpacing: 0.5, fontFamily: poppinsWeight('700'), color: '#FFFFFF', backgroundColor: ROJO, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },

  datos: { gap: espacio[3] },
  datosFila: { flexDirection: 'row', alignItems: 'stretch' },
  dato: { flex: 1, borderWidth: 1.5, borderColor: LINEA, borderRadius: radio.tarjeta, padding: espacio[4], gap: 4, backgroundColor: '#FFFFFF' },
  datoEtiqueta: { fontSize: 14, lineHeight: 20, fontFamily: poppinsWeight('600'), color: TEXTO },
  datoValor: { fontSize: 18, lineHeight: 26, fontFamily: poppinsWeight('600'), color: TINTA },
  datoGrande: { fontSize: 36, lineHeight: 44, fontFamily: poppinsWeight('700') },
  datoAccion: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: tactil.minimo, marginTop: 4 },
  datoAccionTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: TINTA, textDecorationLine: 'underline' },
  sinDato: { fontSize: 16, lineHeight: 22, color: SUAVE },
  completar: { flexDirection: 'row', alignItems: 'center', gap: espacio[2], minHeight: tactil.minimo },
  completarTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: ROJO, textDecorationLine: 'underline' },
  cuerpo: { fontSize: 17, lineHeight: 26, color: TINTA },
  toma: { flexDirection: 'row', alignItems: 'flex-start', gap: espacio[2] },
  tomaTexto: { flex: 1, fontSize: 17, lineHeight: 24, color: TINTA },
  tomaNombre: { fontFamily: poppinsWeight('700') },
  tomaExtra: { color: SUAVE },
  espacioVacio: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 16, borderRadius: 10, borderWidth: 1.5, borderStyle: 'dashed', borderColor: 'rgba(26, 20, 17, 0.3)' },
  espacioVacioTexto: { fontSize: 16, fontFamily: poppinsWeight('600'), color: ROJO },

  contactosCab: { marginTop: espacio[2] },
  contacto: { borderWidth: 1.5, borderColor: LINEA, borderRadius: radio.tarjeta, padding: espacio[4], marginBottom: espacio[3], gap: espacio[3], backgroundColor: '#FFFFFF' },
  contactoPrincipal: { borderColor: TINTA, borderWidth: 2.5, padding: espacio[5] },
  contactoCab: { flexDirection: 'row', alignItems: 'flex-start', gap: espacio[3] },
  prioridad: { width: 32, height: 32, borderRadius: 16, borderWidth: 1.5, borderColor: TEXTO, alignItems: 'center', justifyContent: 'center' },
  prioridadPrincipal: { backgroundColor: TINTA, borderColor: TINTA, width: 40, height: 40, borderRadius: 20 },
  prioridadTexto: { fontSize: 16, fontFamily: poppinsWeight('700'), color: TINTA },
  principalEtiqueta: { fontSize: 12, letterSpacing: 0.6, fontFamily: poppinsWeight('700'), color: TEXTO },
  contactoNombre: { fontSize: 17, lineHeight: 24, fontFamily: poppinsWeight('700'), color: TINTA },
  contactoNombrePrincipal: { fontSize: 22, lineHeight: 30 },
  contactoRelacion: { fontFamily: poppinsWeight('500'), color: TEXTO },
  telefono: { fontSize: 20, lineHeight: 28, fontFamily: poppinsWeight('600'), color: TINTA, fontVariant: ['tabular-nums'] },
  telefonoPrincipal: { fontSize: 28, lineHeight: 36 },
  contactoBotones: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio[2] },
  llamar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: tactil.comodo, paddingHorizontal: espacio[5], borderRadius: radio.control, backgroundColor: ROJO },
  llamarPrincipal: { minHeight: 56 },
  llamarTexto: { fontSize: 16, fontFamily: poppinsWeight('700'), color: '#FFFFFF' },
  llamarTextoPrincipal: { fontSize: 18 },
  whatsapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: tactil.comodo, paddingHorizontal: espacio[4], borderRadius: radio.control, borderWidth: 1.5, borderColor: '#1E5A2A', backgroundColor: '#FFFFFF' },
  whatsappTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: '#1E5A2A' },
  contactoEdicion: { flexDirection: 'row', flexWrap: 'wrap', gap: espacio[2], borderTopWidth: 1, borderTopColor: LINEA, paddingTop: espacio[3] },
  edicionBoton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: tactil.minimo, paddingHorizontal: espacio[3], borderRadius: radio.control, backgroundColor: '#F2F0ED' },
  edicionTexto: { fontSize: 15, fontFamily: poppinsWeight('600'), color: TINTA },
  contactoForm: { borderWidth: 1.5, borderColor: LINEA, borderRadius: radio.tarjeta, padding: espacio[4], marginBottom: espacio[3] },
  botonSecundario: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: radio.control, borderWidth: 1.5, borderColor: 'rgba(26, 20, 17, 0.35)', backgroundColor: '#FFFFFF' },
  botonSecundarioTexto: { fontSize: 16, fontFamily: poppinsWeight('600'), color: ROJO },

  formulario: { borderWidth: 1.5, borderColor: LINEA, borderRadius: radio.tarjeta, padding: espacio[5], gap: espacio[1] },
  campo: { paddingBottom: espacio[4] },
  acciones: { gap: espacio[3], marginTop: espacio[2], marginBottom: espacio[2] },
});

// Pantalla completa: letra enorme, negro sobre blanco.
const pc = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: '#FFFFFF' },
  scroll: { padding: 24, paddingTop: 32, gap: 12, maxWidth: 900, width: '100%', alignSelf: 'center' },
  cab: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, marginBottom: 8 },
  titulo: { fontSize: 16, letterSpacing: 1, fontFamily: poppinsWeight('700'), color: ROJO },
  nombre: { fontSize: 40, lineHeight: 48, fontFamily: poppinsWeight('700'), color: TINTA },
  edad: { fontSize: 24, lineHeight: 32, fontFamily: poppinsWeight('600'), color: TEXTO },
  cerrar: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56, paddingHorizontal: 16, borderRadius: 12, borderWidth: 2, borderColor: TINTA },
  cerrarTexto: { fontSize: 18, fontFamily: poppinsWeight('700'), color: TINTA },
  offline: { fontSize: 16, color: TEXTO },
  etiqueta: { fontSize: 18, letterSpacing: 1, fontFamily: poppinsWeight('700'), color: TEXTO, marginTop: 16 },
  alergias: { gap: 10 },
  alergia: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, borderWidth: 2, borderColor: 'rgba(26,20,17,0.3)' },
  alergiaGrave: { borderColor: ROJO, borderWidth: 4 },
  alergiaTexto: { flex: 1, fontSize: 32, lineHeight: 40, fontFamily: poppinsWeight('700'), color: TINTA },
  fila: { flexDirection: 'row', flexWrap: 'wrap', gap: 24 },
  celda: { minWidth: 200, flex: 1 },
  sangre: { fontSize: 64, lineHeight: 72, fontFamily: poppinsWeight('700'), color: TINTA },
  valor: { fontSize: 28, lineHeight: 36, fontFamily: poppinsWeight('600'), color: TINTA },
  llamar: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 80, marginTop: 24, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 16, backgroundColor: ROJO },
  llamarTexto: { fontSize: 24, lineHeight: 32, fontFamily: poppinsWeight('700'), color: '#FFFFFF' },
  llamarTelefono: { fontSize: 32, lineHeight: 40, fontFamily: poppinsWeight('700'), color: '#FFFFFF', fontVariant: ['tabular-nums'] },
});
