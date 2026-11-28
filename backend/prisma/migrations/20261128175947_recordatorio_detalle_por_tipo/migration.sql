-- AlterTable
ALTER TABLE "recordatorio" ADD COLUMN     "comprimidos_caja" INTEGER,
ADD COLUMN     "especialidad" VARCHAR(100),
ADD COLUMN     "instrucciones" VARCHAR(100),
ADD COLUMN     "lugar" VARCHAR(255),
ADD COLUMN     "motivo" VARCHAR(255),
ADD COLUMN     "nota" VARCHAR(500),
ADD COLUMN     "numero_dosis" VARCHAR(30),
ADD COLUMN     "profesional" VARCHAR(150),
ADD COLUMN     "proxima_dosis" DATE,
ADD COLUMN     "repeticion_horas" INTEGER,
ADD COLUMN     "sin_fin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "vacuna_generada" BOOLEAN NOT NULL DEFAULT false;
