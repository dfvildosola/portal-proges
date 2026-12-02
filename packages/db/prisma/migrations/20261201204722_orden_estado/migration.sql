-- El estado de la orden de Odoo de cada servicio (ADR 0018). Agrega dos columnas con valor por
-- defecto y no borra ni cambia nada más. Las órdenes ya enlazadas quedan PRESUPUESTO (el dueño no
-- las ve) hasta que alguien aprieta «Volver a traer la orden» en su servicio.
--
-- Además, una orden de Odoo queda enlazada a un solo servicio (índice único). Si la base ya tuviera
-- la misma orden en dos servicios, esta migración falla y Railway no publica: hay que desenlazar
-- una a mano antes.
-- CreateEnum
CREATE TYPE "EstadoOrden" AS ENUM ('PRESUPUESTO', 'ENVIADO', 'CONFIRMADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "FacturacionOrden" AS ENUM ('NADA', 'POR_FACTURAR', 'FACTURADA');

-- AlterTable
ALTER TABLE "OrdenDueno" ADD COLUMN     "estado" "EstadoOrden" NOT NULL DEFAULT 'PRESUPUESTO',
ADD COLUMN     "facturacion" "FacturacionOrden" NOT NULL DEFAULT 'NADA';

-- CreateIndex
CREATE UNIQUE INDEX "OrdenDueno_odooOrderId_key" ON "OrdenDueno"("odooOrderId");

