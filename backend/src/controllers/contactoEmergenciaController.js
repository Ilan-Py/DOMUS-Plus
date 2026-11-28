// Controlador de contactos de emergencia — uno-a-muchos por integrante.
// No polimórfico: el único padre posible es integrante_id.
const prisma = require('../config/prisma');
const { verificarPertenenciaDirecta } = require('../utils/grupo');
const { validarCampos } = require('../utils/validacion');

// Tipo y largo de cada campo (ERR-011). Los obligatorios se chequean en cada función.
const REGLAS_CONTACTO = {
    nombre:   { tipo: 'nombrePersona', max: 150 },               // ERR-012: sin números
    telefono: { tipo: 'telefono', max: 30, etiqueta: 'teléfono' }, // ERR-012: formato de teléfono
    relacion: { tipo: 'texto', max: 100, etiqueta: 'relación' }
};

// Cualquier cambio en los contactos cuenta como actualización de la ficha («Actualizada el …»).
function fichaTocada(tx, integranteId) {
    return tx.integrante.update({ where: { id: integranteId }, data: { fichaActualizadaEn: new Date() } });
}

// POST /api/familia/integrantes/:id/contactos-emergencia
async function crearContacto(req, res) {
    const usuarioId    = req.usuario.id;
    const integranteId = Number(req.params.id);
    const { nombre, telefono, relacion } = req.body;

    const errorCampos = validarCampos(req.body, REGLAS_CONTACTO);
    if (errorCampos) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: errorCampos });
    }

    if (!nombre || !nombre.trim() || !telefono || !telefono.trim()) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'nombre y telefono son obligatorios.' });
    }

    try {
        const pertenece = await verificarPertenenciaDirecta('integrante', integranteId, usuarioId);
        if (!pertenece) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Integrante no encontrado.' });
        }

        const nuevo = await prisma.$transaction(async (tx) => {
            // El primero que se carga queda como principal.
            const hayPrincipal = await tx.contactoEmergencia.count({ where: { integranteId, principal: true } });
            const creado = await tx.contactoEmergencia.create({
                data: {
                    integranteId,
                    nombre:   nombre.trim(),
                    telefono: telefono.trim(),
                    relacion: relacion || null,
                    principal: hayPrincipal === 0
                },
                select: { id: true, nombre: true, telefono: true, relacion: true, principal: true }
            });
            await fichaTocada(tx, integranteId);
            return creado;
        });

        return res.status(201).json({ codigo: 201, estado: 'ok', datos: nuevo });
    } catch (err) {
        console.error('crearContacto=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// GET /api/familia/integrantes/:id/contactos-emergencia
async function listarContactos(req, res) {
    const usuarioId    = req.usuario.id;
    const integranteId = Number(req.params.id);

    try {
        const pertenece = await verificarPertenenciaDirecta('integrante', integranteId, usuarioId);
        if (!pertenece) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Integrante no encontrado.' });
        }

        // El principal primero; después, en el orden en que se cargaron (prioridad 2, 3…).
        const contactos = await prisma.contactoEmergencia.findMany({
            where: { integranteId },
            orderBy: [{ principal: 'desc' }, { id: 'asc' }],
            select: { id: true, nombre: true, telefono: true, relacion: true, principal: true }
        });

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: contactos });
    } catch (err) {
        console.error('listarContactos=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// PATCH /api/familia/contactos-emergencia/:id
async function editarContacto(req, res) {
    const usuarioId = req.usuario.id;
    const id        = Number(req.params.id);
    const { nombre, telefono, relacion } = req.body;

    const errorCampos = validarCampos(req.body, REGLAS_CONTACTO);
    if (errorCampos) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: errorCampos });
    }

    // { principal: true } solo (sin nombre ni teléfono) = «Hacer principal».
    const soloPrincipal = req.body.principal === true && nombre === undefined && telefono === undefined;
    if ('principal' in req.body && req.body.principal !== true) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'Para cambiar el principal, marcá otro contacto como principal.' });
    }
    if (!soloPrincipal && (!nombre || !nombre.trim() || !telefono || !telefono.trim())) {
        return res.status(400).json({ codigo: 400, estado: 'error', datos: 'nombre y telefono son obligatorios.' });
    }

    try {
        const contacto = await prisma.contactoEmergencia.findUnique({
            where: { id },
            select: { integranteId: true }
        });
        if (!contacto) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Contacto no encontrado.' });
        }

        const pertenece = await verificarPertenenciaDirecta('integrante', contacto.integranteId, usuarioId);
        if (!pertenece) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Contacto no encontrado.' });
        }

        const data = soloPrincipal ? {} : { nombre: nombre.trim(), telefono: telefono.trim(), relacion: relacion || null };
        await prisma.$transaction(async (tx) => {
            if (req.body.principal === true) {
                // Uno solo por integrante: se desmarca el anterior.
                await tx.contactoEmergencia.updateMany({ where: { integranteId: contacto.integranteId }, data: { principal: false } });
                data.principal = true;
            }
            await tx.contactoEmergencia.update({ where: { id }, data });
            await fichaTocada(tx, contacto.integranteId);
        });

        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id, ...data } });
    } catch (err) {
        console.error('editarContacto=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

// DELETE /api/familia/contactos-emergencia/:id
async function eliminarContacto(req, res) {
    const usuarioId = req.usuario.id;
    const id        = Number(req.params.id);

    try {
        const contacto = await prisma.contactoEmergencia.findUnique({
            where: { id },
            select: { integranteId: true }
        });
        if (!contacto) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Contacto no encontrado.' });
        }

        const pertenece = await verificarPertenenciaDirecta('integrante', contacto.integranteId, usuarioId);
        if (!pertenece) {
            return res.status(404).json({ codigo: 404, estado: 'error', datos: 'Contacto no encontrado.' });
        }

        await prisma.$transaction(async (tx) => {
            const borrado = await tx.contactoEmergencia.delete({ where: { id }, select: { principal: true } });
            // Si se borró el principal, pasa a serlo el más antiguo que queda.
            if (borrado.principal) {
                const siguiente = await tx.contactoEmergencia.findFirst({ where: { integranteId: contacto.integranteId }, orderBy: { id: 'asc' }, select: { id: true } });
                if (siguiente) await tx.contactoEmergencia.update({ where: { id: siguiente.id }, data: { principal: true } });
            }
            await fichaTocada(tx, contacto.integranteId);
        });
        return res.status(200).json({ codigo: 200, estado: 'ok', datos: { id } });
    } catch (err) {
        console.error('eliminarContacto=', err.message);
        return res.status(500).json({ codigo: 500, estado: 'error', datos: 'Error interno del servidor.' });
    }
}

module.exports = { crearContacto, listarContactos, editarContacto, eliminarContacto };
