-- El estado de la orden de Odoo de cada servicio (ADR 0018). Solo agrega dos columnas con valor
-- por defecto: no borra ni cambia nada. Las órdenes ya enlazadas quedan CONFIRMADA y NADA hasta
-- que alguien aprieta «Actualizar».

-- CreateEnum
CREATE TYPE "EstadoOrden" AS ENUM ('PRESUPUESTO', 'ENVIADO', 'CONFIRMADA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "FacturacionOrden" AS ENUM ('NADA', 'POR_FACTURAR', 'FACTURADA');

-- AlterTable
ALTER TABLE "OrdenDueno" ADD COLUMN     "estado" "EstadoOrden" NOT NULL DEFAULT 'CONFIRMADA',
ADD COLUMN     "facturacion" "FacturacionOrden" NOT NULL DEFAULT 'NADA';
