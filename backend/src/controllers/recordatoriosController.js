// Controlador de recordatorios (CU8, CU9)
// Recordatorio es compartido por grupo — grupo_id es el límite de pertenencia,
// creado_por registra quién lo creó pero no filtra.
const { randomUUID } = require('crypto');
const prisma = require('../config/prisma');
const { resolverGrupoId, verificarPertenenciaDirecta } = require('../utils/grupo');
const { verificarPertenenciaVacuna, verificarPertenenciaTratamiento } = require('./saludController');
const { validarCampos, hoyMasAnios, instanteDe } = require('../utils/validacion');

// Tipo, formato y largo de cada campo (ERR-011). Los obligatorios se chequean en cada función.
const REGLAS_RECORDATORIO = {
    vacuna_id:      { tipo: 'id', etiqueta: 'vacuna_id' },
    tratamiento_id: { tipo: 'id', etiqueta: 'tratamiento_id' },
    integrante_id:  { tipo: 'id', etiqueta: 'integrante_id' },
    mascota_id:     { tipo: 'id', etiqueta: 'mascota_id' },
    fecha_hora:     {
        tipo: 'fechaHora', etiqueta: 'fecha y hora', hasta: hoyMasAnios(5),
        mensajeHasta: 'El recordatorio no puede ser a más de 5 años.'
    },
    descripcion:    { tipo: 'texto', max: 255, etiqueta: 'descripción' }
};

const TIPOS_VALIDOS = ['vacuna', 'control', 'medicacion'];

// MEJ-005: recordatorios periódicos. Cada repetición se guarda como un
// recordatorio propio, así el calendario las muestra sin cambios y cada una se
// puede editar, desactivar o borrar sola. Las de una misma serie comparten serie_id.
const DIA_MS = 24 * 60 * 60 * 1000;
const HORA_MS = 60 * 60 * 1000;
const VECES_POR_DEFECTO = 10;
const REGLAS_REPETICION = {
    repetir_cada_dias:  { tipo: 'entero', min: 1, max: 365, etiqueta: 'repetir cada (días)' },
    repetir_cada_horas: { tipo: 'entero', min: 1, max: 24, etiqueta: 'repetir cada (horas)' },
    repetir_veces:      { tipo: 'entero', min: 2, max: 100, etiqueta: 'cantidad de veces' },
    hasta_fecha:        { tipo: 'fecha', etiqueta: 'hasta cuándo', hasta: hoyMasAnios(1), mensajeHasta: 'La repetición puede durar como máximo un año. Para algo más largo, elegí «Sin fecha de fin».' }
};
const ALCANCES_BORRADO = ['este', 'siguientes'];

// Una serie no puede crear más filas que esto de una vez (un antibiótico cada 8 h por 30 días son 90).
const MAX_FILAS = 400;
// «Sin fecha de fin»: se crean los avisos de los próximos 60 días y, al listar, la serie se extiende sola cuando
// le quedan menos de 30 (extenderSeriesSinFin). Así no hace falta un proceso aparte.
const VENTANA_SIN_FIN_DIAS = 60;
const MARGEN_SIN_FIN_DIAS = 30;
const PATRON_HORARIO = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_HORARIOS = 6;

// Datos propios de cada tipo (se guardan sólo los del tipo elegido). Se copian en cada repetición de la serie.
const CAMPOS_POR_TIPO = {
    medicacion: ['instrucciones', 'comprimidos_caja', 'nota'],
    control:    ['profesional', 'especialidad', 'lugar', 'motivo', 'nota'],
    vacuna:     ['numero_dosis', 'proxima_dosis', 'nota']
};
const REGLAS_DETALLE = {
    instrucciones:    { tipo: 'texto', max: 100 },
    comprimidos_caja: { tipo: 'entero', min: 1, max: 1000, etiqueta: 'comprimidos en la caja' },
    nota:             { tipo: 'texto', max: 500 },
    profesional:      { tipo: 'texto', max: 150 },
    especialidad:     { tipo: 'texto', max: 100 },
    lugar:            { tipo: 'texto', max: 255 },
    motivo:           { tipo: 'texto', max: 255 },
    numero_dosis:     { tipo: 'texto', max: 30, etiqueta: 'número de dosis' },
    proxima_dosis:    { tipo: 'fecha', etiqueta: 'próxima dosis', hasta: hoyMasAnios(10), mensajeHasta: 'La próxima dosis no puede ser a más de 10 años.' }
};
const A_PRISMA = {
    instrucciones: 'instrucciones', comprimidos_caja: 'comprimidosCaja', nota: 'nota', profesional: 'profesional',
    especialidad: 'especialidad', lugar: 'lugar', motivo: 'motivo', numero_dosis: 'numeroDosis', proxima_dosis: 'proximaDosis'
};

// Lo que vino en el pedido de los datos del tipo, listo para Prisma. Con `todos`, los campos que no vinieron (o de
// otro tipo) quedan en null: al crear y al cambiar de tipo no queda nada colgado del tipo anterior.
function detalleDe(body, tipo, { todos = true } = {}) {
    const permitidos = CAMPOS_POR_TIPO[tipo] || [];
    const data = {};
    for (const campo of Object.keys(A_PRISMA)) {
        const viene = campo in body;
        if (!todos && !viene) continue;
        const valor = permitidos.includes(campo) && viene ? body[campo] : null;
        if (valor === null || valor === undefined || valor === '') { data[A_PRISMA[campo]] = null; continue; }
        if (campo === 'comprimidos_caja') data.comprimidosCaja = Number(valor);
        else if (campo === 'proxima_dosis') data.proximaDosis = new Date(`${String(valor).slice(0, 10)}T00:00:00Z`);
        else data[A_PRISMA[campo]] = String(valor).trim();
    }
    return data;
}

// --- Fechas en hora de Argentina (UTC−3 fijo, sin horario de verano), sin depender de la zona del servidor.
function diaAR(instante) {
    return new Date(instante.getTime() - 3 * HORA_MS).toISOString().slice(0, 10);
}
function horaAR(instante) {
    return new Date(instante.getTime() - 3 * HORA_MS).toISOString().slice(11, 16);
}
function sumarDias(dia, n) {
    const d = new Date(`${dia}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

// Instantes de una serie. Con `cadaHoras`: desde `inicio`, cada N horas. Con `cadaDias`: cada N días, en cada uno
// de los `horarios` (o a la hora de `inicio`). Termina en `veces` filas, al pasar `limite` o en MAX_FILAS + 1
// (para poder avisar que son demasiadas). Nunca devuelve instantes de antes de `desde`.
function generarInstantes({ inicio, cadaDias, cadaHoras, horarios, veces, limite, desde }) {
    const instantes = [];
    const tope = veces || MAX_FILAS + 1;
    const lleno = () => instantes.length >= tope;
    if (cadaHoras) {
        for (let t = inicio.getTime(); !lleno() && (!limite || t <= limite.getTime()); t += cadaHoras * HORA_MS) {
            if (t >= desde.getTime()) instantes.push(new Date(t));
        }
        return instantes;
    }
    const hs = horarios && horarios.length ? [...horarios].sort() : [horaAR(inicio)];
    const paso = cadaDias || 0;
    for (let dia = diaAR(inicio), vuelta = 0; !lleno(); dia = sumarDias(dia, paso), vuelta += 1) {
        for (const h of hs) {
            const t = instanteDe(`${dia} ${h}`);
            if (limite && t > limite) return instantes;
            if (t >= desde && !lleno()) instantes.push(t);
        }
        if (!paso) break; // sin repetición: sólo el día elegido
        if (vuelta > 4000) break; // red de seguridad
    }
    return instantes;
}

// "Para quién": integrante_id o mascota_id (ninguno o uno solo), y del grupo del usuario.
// Devuelve { error, status } o { integranteId, mascotaId }.
async function resolverParaQuien(body, usuarioId) {
    const { integrante_id, mascota_id } = body;
    if (integrante_id && mascota_id) {
        return { status: 400, error: 'Solo puede indicarse integrante_id o mascota_id, no ambos.' };
    }
    if (integrante_id && !(await verificarPertenenciaDirecta('integrante', integrante_id, usuarioId))) {
        return { status: 404, error: 'Integrante no encontrado.' };
    }
    if (mascota_id && !(await verificarPertenenciaDirecta('mascota', mascota_id, usuarioId))) {
        return { status: 404, error: 'Mascota no encontrada.' };
    }
    return {
        integranteId: integrante_id ? Number(integrante_id) : null,
        mascotaId:    mascota_id    ? Number(mascota_id)    : null
    };
}

const hay = (v) => v !== undefined && v !== null && v !== '';
const error400 = (res, datos) => res.status(400).json({ codigo: 400, estado: 'error', datos });

// POST /api/recordatorios
//   Repetición (opcional, MEJ-005 ampliado):
//     repetir_cada_dias (1–365) y/o horarios ["08:00","20:00"] (varias veces por día)
//     repetir_cada_horas (1–24, sólo medicación: «cada 8 h»)
//   Hasta cuándo (uno solo): repetir_veces (2–100) · hasta_fecha (AAAA-MM-DD, inclusive) · sin_fin (sólo medicación)
//   Datos del tipo: ver CAMPOS_POR_TIPO.
async function crearRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const {
        vacuna_id, tratamiento_id, tipo, fecha_hora, descripcion,
        repetir_cada_dias, repetir_cada_horas, repetir_veces, hasta_fecha, sin_fin, horarios
    } = req.body;

    const errorCampos = validarCampos(req.body, { ...REGLAS_RECORDATORIO, ...REGLAS_REPETICION, ...REGLAS_DETALLE });
    if (errorCampos) return error400(res, errorCampos);

    if (!tipo || !fecha_hora) return error400(res, 'Elegí el tipo, la fecha y la hora.');
    if (!TIPOS_VALIDOS.includes(tipo)) return error400(res, `tipo debe ser uno de: ${TIPOS_VALIDOS.join(', ')}.`);

    if (horarios !== undefined && horarios !== null) {
        if (!Array.isArray(horarios) || horarios.length < 1 || horarios.length > MAX_HORARIOS
            || !horarios.every((h) => typeof h === 'string' && PATRON_HORARIO.test(h))
            || new Set(horarios).size !== horarios.length) {
            return error400(res, `Los horarios tienen que ser entre 1 y ${MAX_HORARIOS}, distintos y con formato HH:mm.`);
        }
    }
    const porDias = hay(repetir_cada_dias);
    const porHoras = hay(repetir_cada_horas);
    const sinFin = sin_fin === true || sin_fin === 'true';
    const finales = [hay(repetir_veces), hay(hasta_fecha), sinFin].filter(Boolean).length;
    if (porDias && porHoras) return error400(res, 'Elegí cada cuántos días o cada cuántas horas, no las dos cosas.');
    if (porHoras && horarios) return error400(res, 'Con «cada tantas horas» no se eligen horarios: va desde la primera dosis.');
    if (porHoras && tipo !== 'medicacion') return error400(res, 'Sólo la medicación se repite cada tantas horas.');
    if (finales > 1) return error400(res, 'Elegí una sola forma de terminar: cantidad de veces, hasta una fecha o sin fecha de fin.');
    if (finales === 1 && !porDias && !porHoras) return error400(res, 'Indicá cada cuántos días u horas se repite.');
    if (sinFin && tipo !== 'medicacion') return error400(res, 'Sólo la medicación puede seguir sin fecha de fin.');
    // Una vacuna diaria o un turno diario no tienen sentido (pasó con la serie «Si»): mínimo de días según el tipo.
    const MINIMO_DIAS = { medicacion: 1, control: 7, vacuna: 28 };
    if (porDias && Number(repetir_cada_dias) < MINIMO_DIAS[tipo]) {
        return error400(res, tipo === 'vacuna' ? 'Una vacuna no se repite tan seguido: elegí 28 días o más.' : 'Un turno no se repite tan seguido: elegí 7 días o más.');
    }

    const ahora = new Date();
    const inicio = instanteDe(fecha_hora);
    if (!horarios && inicio <= ahora) {
        return error400(res, 'Elegí una hora que todavía no pasó. Para anotar una dosis que ya se dio, marcala en Hoy.');
    }
    if (hay(hasta_fecha) && String(hasta_fecha).slice(0, 10) < diaAR(inicio)) {
        return error400(res, 'La fecha de fin tiene que ser el mismo día del inicio o después.');
    }
    const seRepite = porDias || porHoras;
    const limite = hay(hasta_fecha)
        ? instanteDe(`${String(hasta_fecha).slice(0, 10)} 23:59`)
        : sinFin ? instanteDe(`${sumarDias(diaAR(inicio), VENTANA_SIN_FIN_DIAS)} 23:59`) : null;
    const instantes = generarInstantes({
        inicio,
        cadaDias: porDias ? Number(repetir_cada_dias) : null,
        cadaHoras: porHoras ? Number(repetir_cada_horas) : null,
        horarios,
        veces: hay(repetir_veces) ? Number(repetir_veces) : seRepite && !limite ? VECES_POR_DEFECTO : null,
        limite,
        desde: ahora
    });
    if (instantes.length === 0) return error400(res, 'Todos esos horarios ya pasaron. Elegí otro día u otro horario.');
    if (instantes.length > MAX_FILAS) {
        return error400(res, `Serían más de ${MAX_FILAS} avisos de una vez. Acortá el período o elegí «Sin fecha de fin».`);
    }

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Primero creá tu familia o sumate a una con un código.' });
        }

        // La vacuna/tratamiento vinculado tiene que ser de este grupo — sin esto
        // se podía colgar un recordatorio de la vacuna de otra familia.
        if (vacuna_id && !(await verificarPertenenciaVacuna(vacuna_id, usuarioId))) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Vacuna no encontrada.' });
        }
        if (tratamiento_id && !(await verificarPertenenciaTratamiento(tratamiento_id, usuarioId))) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Tratamiento no encontrado.' });
        }

        const paraQuien = await resolverParaQuien(req.body, usuarioId);
        if (paraQuien.error) {
            return res.status(paraQuien.status).json({ codigo: paraQuien.status, estado: 'error', datos: paraQuien.error });
        }

        const base = {
            grupoId,
            integranteId:  paraQuien.integranteId,
            mascotaId:     paraQuien.mascotaId,
            creadoPor:     usuarioId,
            vacunaId:      vacuna_id      ? Number(vacuna_id)      : null,
            tratamientoId: tratamiento_id ? Number(tratamiento_id) : null,
            tipo,
            descripcion:   descripcion || null,
            ...detalleDe(req.body, tipo),
            repeticionDias:  porDias ? Number(repetir_cada_dias) : null,
            repeticionHoras: porHoras ? Number(repetir_cada_horas) : null,
            sinFin
        };
        // Varias filas (varios horarios en un día, sin repetición) también forman una serie: se borran juntas.
        const serieId = instantes.length > 1 || seRepite ? randomUUID() : null;
        const filas = instantes.map((fechaHora) => ({ ...base, fechaHora, serieId }));
        const creados = await prisma.$transaction(
            filas.map((data) => prisma.recordatorio.create({
                data,
                select: { id: true, tipo: true, fechaHora: true, serieId: true, repeticionDias: true, repeticionHoras: true, sinFin: true }
            }))
        );

        // Se devuelve el primero (como antes) más cuántos se crearon en total.
        return res.status(201).json({ codigo: 201, estado: 'ok', datos: { ...creados[0], cantidad: creados.length } });
    } catch (err) {
        console.error('crearRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// Series «sin fecha de fin»: si a una le quedan menos de MARGEN_SIN_FIN_DIAS días de avisos, se le agregan los que
// faltan hasta VENTANA_SIN_FIN_DIAS desde hoy, con el mismo ritmo (cada N horas, o cada N días en los mismos
// horarios del último día) y los mismos datos. Se llama al listar, así que no hace falta un proceso programado.
const CAMPOS_COPIADOS = [
    'grupoId', 'creadoPor', 'vacunaId', 'tratamientoId', 'tipo', 'descripcion', 'serieId', 'repeticionDias',
    'repeticionHoras', 'sinFin', 'integranteId', 'mascotaId', 'instrucciones', 'comprimidosCaja', 'nota',
    'profesional', 'especialidad', 'lugar', 'motivo', 'numeroDosis', 'proximaDosis'
];
async function extenderSeriesSinFin(grupoId) {
    const ahora = new Date();
    const margen = new Date(ahora.getTime() + MARGEN_SIN_FIN_DIAS * DIA_MS);
    const series = await prisma.recordatorio.groupBy({
        by: ['serieId'],
        where: { grupoId, sinFin: true, serieId: { not: null } },
        _max: { fechaHora: true }
    });
    for (const s of series.filter((x) => x._max.fechaHora < margen)) {
        const ultimo = await prisma.recordatorio.findFirst({ where: { grupoId, serieId: s.serieId }, orderBy: { fechaHora: 'desc' } });
        if (!ultimo || (!ultimo.repeticionDias && !ultimo.repeticionHoras)) continue;
        const limite = instanteDe(`${sumarDias(diaAR(ahora), VENTANA_SIN_FIN_DIAS)} 23:59`);
        let instantes;
        if (ultimo.repeticionHoras) {
            instantes = generarInstantes({ inicio: new Date(ultimo.fechaHora.getTime() + ultimo.repeticionHoras * HORA_MS), cadaHoras: ultimo.repeticionHoras, limite, desde: ahora });
        } else {
            // Horarios del último día de la serie.
            const dia = diaAR(ultimo.fechaHora);
            const delDia = await prisma.recordatorio.findMany({
                where: { grupoId, serieId: s.serieId, fechaHora: { gte: instanteDe(`${dia} 00:00`), lte: ultimo.fechaHora } },
                select: { fechaHora: true }
            });
            const horarios = [...new Set(delDia.map((r) => horaAR(r.fechaHora)))];
            const siguiente = sumarDias(dia, ultimo.repeticionDias);
            instantes = generarInstantes({ inicio: instanteDe(`${siguiente} ${horarios.sort()[0]}`), cadaDias: ultimo.repeticionDias, horarios, limite, desde: ahora });
        }
        const base = Object.fromEntries(CAMPOS_COPIADOS.map((c) => [c, ultimo[c]]));
        const filas = instantes.slice(0, MAX_FILAS).map((fechaHora) => ({ ...base, fechaHora }));
        if (filas.length) await prisma.recordatorio.createMany({ data: filas });
    }
}

// CU9 — Todos los miembros del grupo ven los mismos recordatorios
async function listarRecordatorios(req, res) {
    const usuarioId = req.usuario.id;
    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(200).json({ codigo: 200, estado: 'ok', datos: [] });
        }

        try {
            await extenderSeriesSinFin(grupoId);
        } catch (err) {
            // Si falla, se listan igual los que ya hay.
            console.error('extenderSeriesSinFin=', err.message);
        }

        const recordatorios = await prisma.recordatorio.findMany({
            where: { grupoId },
            orderBy: { fechaHora: 'asc' },
            select: {
                id: true, vacunaId: true, tratamientoId: true,
                tipo: true, fechaHora: true, descripcion: true,
                activo: true, creadoPor: true,
                integranteId: true, mascotaId: true,
                serieId: true, repeticionDias: true, repeticionHoras: true, sinFin: true,
                instrucciones: true, comprimidosCaja: true, nota: true,
                profesional: true, especialidad: true, lugar: true, motivo: true,
                numeroDosis: true, proximaDosis: true,
                estado: true, hechoA: true,
                // Sólo el nombre de quien marcó (para «Dada por Mónica a las 08:10»), nunca otros datos.
                marcadoPor: { select: { id: true, nombre: true } }
            }
        });

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: recordatorios });
    } catch (err) {
        console.error('listarRecordatorios=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// vacuna_id/tratamiento_id no se editan — el vínculo no es reasignable
async function editarRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const id = Number(req.params.id);
    const { tipo, fecha_hora, descripcion } = req.body;

    const errorCampos = validarCampos(req.body, { ...REGLAS_RECORDATORIO, ...REGLAS_DETALLE });
    if (errorCampos) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: errorCampos });
    }

    if (!tipo || !fecha_hora) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'Elegí el tipo, la fecha y la hora.' });
    }
    if (!TIPOS_VALIDOS.includes(tipo)) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: `tipo debe ser uno de: ${TIPOS_VALIDOS.join(', ')}.` });
    }
    if (instanteDe(fecha_hora) <= new Date()) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'Elegí una hora que todavía no pasó. Para anotar una dosis que ya se dio, marcala en Hoy.' });
    }

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        // Datos del tipo: sólo los que vienen en el pedido (los clientes viejos no los mandan y no se borran).
        const data = { tipo, fechaHora: instanteDe(fecha_hora), descripcion: descripcion || null, ...detalleDe(req.body, tipo, { todos: false }) };
        // "Para quién" sólo se toca si el pedido lo incluye (los clientes viejos no lo mandan).
        if ('integrante_id' in req.body || 'mascota_id' in req.body) {
            const paraQuien = await resolverParaQuien(req.body, usuarioId);
            if (paraQuien.error) {
                return res.status(paraQuien.status).json({ codigo: paraQuien.status, estado: 'error', datos: paraQuien.error });
            }
            data.integranteId = paraQuien.integranteId;
            data.mascotaId = paraQuien.mascotaId;
        }

        const resultado = await prisma.recordatorio.updateMany({
            where: { id, grupoId },
            data
        });
        if (resultado.count === 0) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id, tipo, fecha_hora, descripcion: descripcion || null } });
    } catch (err) {
        console.error('editarRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// DELETE /api/recordatorios/:id               → borra sólo ese
// DELETE /api/recordatorios/:id?alcance=siguientes → ese y los posteriores de su serie (MEJ-005)
async function eliminarRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const id = Number(req.params.id);
    const alcance = req.query.alcance || 'este';

    if (!ALCANCES_BORRADO.includes(alcance)) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: `alcance debe ser uno de: ${ALCANCES_BORRADO.join(', ')}.` });
    }

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        const recordatorio = await prisma.recordatorio.findFirst({
            where: { id, grupoId },
            select: { serieId: true, fechaHora: true }
        });
        if (!recordatorio) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        // Sin serie (o "sólo este") se borra únicamente ese recordatorio.
        const where = alcance === 'siguientes' && recordatorio.serieId
            ? { grupoId, serieId: recordatorio.serieId, fechaHora: { gte: recordatorio.fechaHora } }
            : { id, grupoId };
        const resultado = await prisma.recordatorio.deleteMany({ where });
        // Cortar una serie «sin fin» desde acá: lo que queda deja de extenderse solo.
        if (alcance === 'siguientes' && recordatorio.serieId) {
            await prisma.recordatorio.updateMany({ where: { grupoId, serieId: recordatorio.serieId }, data: { sinFin: false } });
        }

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id, eliminados: resultado.count } });
    } catch (err) {
        console.error('eliminarRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

async function desactivarRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const id = Number(req.params.id);

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        // Compatibilidad con la app anterior: «desactivar» = marcar como hecho ahora.
        const resultado = await prisma.recordatorio.updateMany({
            where: { id, grupoId },
            data: { activo: false, estado: 'hecho', hechoA: new Date(), hechoPor: usuarioId }
        });
        if (resultado.count === 0) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: 'Recordatorio desactivado.' });
    } catch (err) {
        console.error('desactivarRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// PATCH /api/recordatorios/:id/marcar  { estado: 'hecho' | 'omitido', hecho_a? }
// Marca una dosis como dada o como «no se dio» (un turno: fue / no fue). `hecho_a` es cuándo pasó; si no viene,
// ahora. No puede ser futura ni de antes de que existiera el recordatorio menos un día (una dosis adelantada).
const ESTADOS_MARCA = ['hecho', 'omitido'];
const REGLAS_MARCA = { hecho_a: { tipo: 'fechaHora', etiqueta: 'hora en que pasó' } };
const MARGEN_FUTURO_MS = 5 * 60 * 1000; // relojes del celular un poco adelantados

async function marcarRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const id = Number(req.params.id);
    const { estado, hecho_a } = req.body;

    if (!ESTADOS_MARCA.includes(estado)) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'Elegí si se hizo o no se hizo.' });
    }
    const errorCampos = validarCampos(req.body, REGLAS_MARCA);
    if (errorCampos) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: errorCampos });
    }
    const hechoA = hecho_a ? instanteDe(hecho_a) : new Date();
    if (hechoA.getTime() > Date.now() + MARGEN_FUTURO_MS) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'La hora no puede ser después de ahora.' });
    }

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }
        const recordatorio = await prisma.recordatorio.findFirst({
            where: { id, grupoId },
            select: {
                fechaHora: true, tipo: true, descripcion: true, numeroDosis: true, proximaDosis: true, nota: true,
                integranteId: true, mascotaId: true, vacunaId: true, vacunaGenerada: true
            }
        });
        if (!recordatorio) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }
        if (hechoA.getTime() < recordatorio.fechaHora.getTime() - DIA_MS) {
            return res.status(400).json({ codigo: 400, estado: 'error', datos: 'La hora no puede ser más de un día antes de lo programado.' });
        }

        const data = { activo: false, estado, hechoA, hechoPor: usuarioId };
        await prisma.$transaction(async (tx) => {
            // Una vacuna dada (de alguien, y que no venía de la libreta) queda registrada en la libreta con su próxima
            // dosis: eso alimenta el sello de «al día» y los avisos de vacunas próximas.
            const esVacunaDeAlguien = recordatorio.tipo === 'vacuna' && (recordatorio.integranteId || recordatorio.mascotaId);
            if (estado === 'hecho' && esVacunaDeAlguien && !recordatorio.vacunaId) {
                const nombre = [recordatorio.descripcion || 'Vacuna', recordatorio.numeroDosis && `(${recordatorio.numeroDosis})`].filter(Boolean).join(' ');
                const vacuna = await tx.vacuna.create({
                    data: {
                        integranteId: recordatorio.integranteId,
                        mascotaId: recordatorio.mascotaId,
                        nombre: nombre.slice(0, 150),
                        fechaAplicacion: new Date(`${diaAR(hechoA)}T00:00:00Z`),
                        proximaDosis: recordatorio.proximaDosis,
                        notas: recordatorio.nota
                    },
                    select: { id: true }
                });
                data.vacunaId = vacuna.id;
                data.vacunaGenerada = true;
            }
            if (estado === 'omitido' && recordatorio.vacunaGenerada && recordatorio.vacunaId) {
                await tx.vacuna.deleteMany({ where: { id: recordatorio.vacunaId } });
                data.vacunaId = null;
                data.vacunaGenerada = false;
            }
            await tx.recordatorio.updateMany({ where: { id, grupoId }, data });
        });
        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id, estado, hecho_a: hechoA, vacuna_id: data.vacunaId ?? recordatorio.vacunaId } });
    } catch (err) {
        console.error('marcarRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// PATCH /api/recordatorios/:id/reactivar — «Deshacer»: vuelve a pendiente y borra la marca.
async function reactivarRecordatorio(req, res) {
    const usuarioId = req.usuario.id;
    const id = Number(req.params.id);

    try {
        const grupoId = await resolverGrupoId(usuarioId);
        if (!grupoId) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }
        const recordatorio = await prisma.recordatorio.findFirst({ where: { id, grupoId }, select: { vacunaId: true, vacunaGenerada: true } });
        if (!recordatorio) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'No encontramos ese aviso. Puede que alguien lo haya eliminado.' });
        }
        const data = { activo: true, estado: 'pendiente', hechoA: null, hechoPor: null };
        await prisma.$transaction(async (tx) => {
            // Si la marca había registrado la vacuna en la libreta, «Deshacer» también la saca.
            if (recordatorio.vacunaGenerada && recordatorio.vacunaId) {
                await tx.vacuna.deleteMany({ where: { id: recordatorio.vacunaId } });
                data.vacunaId = null;
                data.vacunaGenerada = false;
            }
            await tx.recordatorio.updateMany({ where: { id, grupoId }, data });
        });
        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id, estado: 'pendiente' } });
    } catch (err) {
        console.error('reactivarRecordatorio=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

module.exports = {
    crearRecordatorio, listarRecordatorios, editarRecordatorio, eliminarRecordatorio, desactivarRecordatorio,
    marcarRecordatorio, reactivarRecordatorio
};
