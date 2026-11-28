-- AlterTable
ALTER TABLE "contacto_emergencia" ADD COLUMN     "principal" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "integrante" ADD COLUMN     "alergias_graves" TEXT,
ADD COLUMN     "condiciones" TEXT,
ADD COLUMN     "dispositivos" TEXT,
ADD COLUMN     "donante" BOOLEAN,
ADD COLUMN     "ficha_actualizada_en" TIMESTAMP(3),
ADD COLUMN     "medico_cabecera" VARCHAR(150),
ADD COLUMN     "medico_telefono" VARCHAR(30),
ADD COLUMN     "numero_afiliado" VARCHAR(50),
ADD COLUMN     "obra_social" VARCHAR(100);
