import React, { useState, useEffect, useMemo } from 'react';
import { Contrato, Pago, Cliente } from '../../types/database';
import { useData } from '../../context/DataContext';
import { toast } from 'sonner';
import { 
  X, 
  User, 
  CreditCard, 
  FileText, 
  Building2, 
  Plus,
  Eye,
  Trash2,
  AlertTriangle,
  AlertCircle,
  Layers,
  CheckCircle2,
  Mail,
  MapPin,
  Compass,
  Edit2,
  Save,
  Phone,
  MessageCircle,
  RotateCcw,
  UserX,
  ArrowLeftRight
} from 'lucide-react';
import { DesistirClienteModal } from '../cobranzas/DesistirClienteModal';
import { ReactivarClienteModal } from '../cobranzas/ReactivarClienteModal';
import { CambiarLoteModal } from './CambiarLoteModal';

const MESES_COMPLETOS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
];

interface PagoCuotaMeta {
  isCuota: boolean;
  cuotaLabel: string;
  mesLabel: string;
  badgeStyle: string;
}

function getMesParaCuota(
  numeroCuota: number,
  fechaPrimerPago?: string | null,
  proximoVencimiento?: string | null,
  proximoNumeroCuota?: number | null,
  totalCuotasPagadas?: number
): string {
  if (fechaPrimerPago) {
    const parts = fechaPrimerPago.split('T')[0].split('-').map(Number);
    if (parts.length === 3 && parts[0] && parts[1]) {
      const d = new Date(parts[0], parts[1] - 1 + (numeroCuota - 1), 1);
      return `${MESES_COMPLETOS[d.getMonth()]} ${d.getFullYear()}`;
    }
  }

  if (proximoVencimiento) {
    const parts = proximoVencimiento.split('T')[0].split('-').map(Number);
    if (parts.length === 3 && parts[0] && parts[1]) {
      const proxNum = Number(proximoNumeroCuota) || ((totalCuotasPagadas || 0) + 1);
      const diff = proxNum - numeroCuota;
      const d = new Date(parts[0], parts[1] - 1 - diff, 1);
      return `${MESES_COMPLETOS[d.getMonth()]} ${d.getFullYear()}`;
    }
  }

  return '';
}

function isPagoCuotaMensual(tipoPago?: string): boolean {
  const tp = (tipoPago || '').toUpperCase().trim();
  if (!tp) return true;
  if (
    tp.includes('INICIAL') ||
    tp.includes('SEPARACION') ||
    tp.includes('CONTADO') ||
    tp.includes('AMORTIZACION')
  ) {
    return false;
  }
  return true;
}

interface ContratoDetailModalProps {
  contrato: Contrato | null;
  onClose: () => void;
}

export const ContratoDetailModal: React.FC<ContratoDetailModalProps> = ({ contrato: initialContrato, onClose }) => {
  const { 
    pagos = [], 
    setSelectedContractForPayment, 
    cobranzas = [], 
    eliminarPago, 
    setActiveVoucher, 
    contratos = [], 
    setSelectedContractDetail,
    clientes = [],
    actualizarCliente
  } = useData();
  const [contrato, setContrato] = useState<Contrato | null>(initialContrato);
  const [pagoToDelete, setPagoToDelete] = useState<Pago | null>(null);
  const [isDeletingPago, setIsDeletingPago] = useState<boolean>(false);
  const [showDesistirModal, setShowDesistirModal] = useState<boolean>(false);
  const [showReactivarModal, setShowReactivarModal] = useState<boolean>(false);
  const [showCambiarLoteModal, setShowCambiarLoteModal] = useState<boolean>(false);

  // Client editing state
  const [isEditingCliente, setIsEditingCliente] = useState(false);
  const [editForm, setEditForm] = useState({
    correo: '',
    direccion: '',
    telefono: '',
    distrito: '',
    provincia: '',
    departamento: ''
  });
  const [isSavingCliente, setIsSavingCliente] = useState(false);

  useEffect(() => {
    setContrato(initialContrato);
    setIsEditingCliente(false);
  }, [initialContrato]);

  // ALL hooks MUST be called unconditionally at the top of the component before any early return!
  const matchCobranza = useMemo(() => {
    if (!contrato) return undefined;
    return (cobranzas || []).find(
      c => c.codigo_contrato === contrato.codigo_contrato ||
           String(c.contrato_id) === String(contrato.id)
    );
  }, [cobranzas, contrato]);

  const contractPagos = useMemo(() => {
    if (!contrato) return [];
    return (pagos || []).filter(
      p => String(p.contrato_id) === String(contrato.id) ||
           (p.codigo_contrato && p.codigo_contrato === contrato.codigo_contrato)
    );
  }, [pagos, contrato]);

  // Calcular número de cuota y mes correspondiente para cada pago del contrato
  const { pagosConMeta, cuotasPrevias } = useMemo(() => {
    if (!contrato || contractPagos.length === 0) {
      return { pagosConMeta: [] as Array<{ pago: Pago; meta: PagoCuotaMeta }>, cuotasPrevias: 0 };
    }

    // 1. Ordenar cronológicamente ascendente (más antiguo primero) para numerar cuotas con precisión
    const asc = [...contractPagos].sort((a, b) => {
      const cmpFecha = (a.fecha_pago || '').localeCompare(b.fecha_pago || '');
      if (cmpFecha !== 0) return cmpFecha;
      return Number(a.id || 0) - Number(b.id || 0);
    });

    const montoCuota = Number(matchCobranza?.monto_cuota || contrato.monto_cuota || 0);
    const getCuotasCubiertas = (p: Pago) =>
      montoCuota > 0 ? Math.max(1, Math.round(Number(p.monto || 0) / montoCuota)) : 1;

    const cuotaPagos = asc.filter(p => isPagoCuotaMensual(p.tipo_pago));
    const totalCuotasEnHistorial = cuotaPagos.reduce((sum, p) => sum + getCuotasCubiertas(p), 0);

    const totalCuotasPagadas = Number(
      matchCobranza?.cuotas_pagadas ?? contrato.cuotas_pagadas_base ?? totalCuotasEnHistorial
    );

    const primeraCuotaHistorial = Math.max(1, totalCuotasPagadas - totalCuotasEnHistorial + 1);
    const previas = Math.max(0, primeraCuotaHistorial - 1);

    const fechaPrimerPago = matchCobranza?.fecha_primer_pago || contrato.fecha_primer_pago;
    const proxVenc = matchCobranza?.proximo_vencimiento;
    const proxNum = matchCobranza?.proximo_numero_cuota;

    const metaById = new Map<string, PagoCuotaMeta>();
    let cursor = primeraCuotaHistorial;

    for (const p of asc) {
      const tp = (p.tipo_pago || '').toUpperCase().trim();
      const key = String(p.id);

      if (isPagoCuotaMensual(p.tipo_pago)) {
        const cant = getCuotasCubiertas(p);
        const inicio = cursor;
        const fin = cursor + cant - 1;
        cursor += cant;

        const mesInicio = getMesParaCuota(inicio, fechaPrimerPago, proxVenc, proxNum, totalCuotasPagadas);
        const mesFin = fin > inicio
          ? getMesParaCuota(fin, fechaPrimerPago, proxVenc, proxNum, totalCuotasPagadas)
          : '';

        metaById.set(key, {
          isCuota: true,
          cuotaLabel: fin > inicio ? `Cuotas ${inicio} - ${fin}` : `Cuota ${inicio}`,
          mesLabel: fin > inicio && mesFin ? `${mesInicio} - ${mesFin}` : (mesInicio || 'Mes por definir'),
          badgeStyle: 'bg-emerald-700 text-white'
        });
      } else if (tp.includes('INICIAL')) {
        metaById.set(key, {
          isCuota: false,
          cuotaLabel: 'Inicial',
          mesLabel: 'Pago inicial',
          badgeStyle: 'bg-amber-600 text-white'
        });
      } else if (tp.includes('SEPARACION')) {
        metaById.set(key, {
          isCuota: false,
          cuotaLabel: 'Separación',
          mesLabel: 'Reserva',
          badgeStyle: 'bg-slate-600 text-white'
        });
      } else if (tp.includes('CONTADO')) {
        metaById.set(key, {
          isCuota: false,
          cuotaLabel: 'Al Contado',
          mesLabel: 'Cancelación total',
          badgeStyle: 'bg-blue-700 text-white'
        });
      } else if (tp.includes('AMORTIZACION')) {
        metaById.set(key, {
          isCuota: false,
          cuotaLabel: 'Amortización',
          mesLabel: 'Abono a capital',
          badgeStyle: 'bg-slate-700 text-white'
        });
      } else {
        metaById.set(key, {
          isCuota: false,
          cuotaLabel: p.tipo_pago || 'Pago',
          mesLabel: '',
          badgeStyle: 'bg-slate-600 text-white'
        });
      }
    }

    // 2. Mostrar en la tabla del más reciente al más antiguo
    const desc = [...asc].reverse().map(pago => ({
      pago,
      meta: metaById.get(String(pago.id))!
    }));

    return { pagosConMeta: desc, cuotasPrevias: previas };
  }, [contractPagos, contrato, matchCobranza]);

  const clientContracts = useMemo(() => {
    if (!contrato) return [];
    const cliente = contrato.cliente || (contrato as any).clientes;
    const dni = cliente?.dni;
    const clId = contrato.cliente_id;
    const nombre = (cliente?.nombres_apellidos || '').trim().toLowerCase();

    const matches = (contratos || []).filter(c => {
      if (!c) return false;
      const cCli = c.cliente || (c as any).clientes;
      if (dni && cCli?.dni && cCli.dni === dni) return true;
      if (clId && c.cliente_id && String(c.cliente_id) === String(clId)) return true;
      if (nombre && cCli?.nombres_apellidos && cCli.nombres_apellidos.trim().toLowerCase() === nombre) return true;
      return String(c.id) === String(contrato.id);
    });

    return matches.length > 0 ? matches : [contrato];
  }, [contratos, contrato]);

  const totalAbonadoLote = useMemo(() => {
    return contractPagos.reduce((acc, p) => acc + Number(p.monto || 0), 0);
  }, [contractPagos]);

  // Resolve full client information by cross-referencing with context clients (which loads all columns from Supabase)
  const fullCliente: Cliente | undefined = useMemo(() => {
    if (!contrato) return undefined;
    const cl = contrato.cliente || (contrato as any).clientes;
    const found = (clientes || []).find(c => 
      (c.id && (c.id === contrato.cliente_id || c.id === cl?.id)) ||
      (c.dni && cl?.dni && c.dni === cl.dni) ||
      (c.nombres_apellidos && cl?.nombres_apellidos && c.nombres_apellidos.trim().toLowerCase() === cl.nombres_apellidos.trim().toLowerCase())
    );

    if (found) {
      return {
        ...found,
        correo: found.correo || cl?.correo || '',
        direccion: found.direccion || cl?.direccion || '',
        telefono: found.telefono || cl?.telefono || '',
        distrito: found.distrito || cl?.distrito || '',
        provincia: found.provincia || cl?.provincia || '',
        departamento: found.departamento || cl?.departamento || '',
      };
    }
    return cl;
  }, [contrato, clientes]);

  // Early return after all hooks are executed
  if (!contrato) return null;

  const isContado = contrato.forma_compra === 'CONTADO' || contrato.estado === 'LIQUIDADO';
  const cliente = fullCliente || contrato.cliente || (contrato as any).clientes;
  const lote = contrato.lote || (contrato as any).lotes;

  const handleSelectContract = (c: Contrato) => {
    setContrato(c);
    setSelectedContractDetail(c);
    setIsEditingCliente(false);
  };

  const handleStartEditCliente = () => {
    setEditForm({
      correo: cliente?.correo || '',
      direccion: cliente?.direccion || '',
      telefono: cliente?.telefono || '',
      distrito: cliente?.distrito || '',
      provincia: cliente?.provincia || '',
      departamento: cliente?.departamento || ''
    });
    setIsEditingCliente(true);
  };

  const handleSaveCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliente?.id) {
      toast.error('No se puede actualizar el cliente porque no tiene un ID registrado');
      return;
    }
    setIsSavingCliente(true);
    try {
      const res = await actualizarCliente(cliente.id, {
        correo: editForm.correo.trim(),
        direccion: editForm.direccion.trim(),
        telefono: editForm.telefono.trim(),
        distrito: editForm.distrito.trim(),
        provincia: editForm.provincia.trim(),
        departamento: editForm.departamento.trim()
      });
      if (res.success) {
        toast.success('Datos del cliente actualizados', {
          description: 'Se guardó correo, teléfono y dirección correctamente.'
        });
        setIsEditingCliente(false);
      } else {
        toast.error('Error al actualizar datos', {
          description: res.error || 'Ocurrió un error en Supabase.'
        });
      }
    } catch (err: any) {
      toast.error('Error inesperado', {
        description: err?.message || 'No se pudo guardar la información.'
      });
    } finally {
      setIsSavingCliente(false);
    }
  };

  const handleOpenAbonar = () => {
    if (matchCobranza) {
      onClose();
      setSelectedContractForPayment(matchCobranza);
    }
  };

  const handleConfirmDeletePago = async () => {
    if (!pagoToDelete) return;
    setIsDeletingPago(true);
    try {
      const res = await eliminarPago(pagoToDelete.id);
      if (res.success) {
        toast.success('Pago anulado exitosamente', {
          description: `Se eliminó el pago de S/ ${Number(pagoToDelete.monto).toLocaleString('es-PE', { minimumFractionDigits: 2 })} y se actualizó el contrato.`
        });
        setPagoToDelete(null);
      } else {
        toast.error('Error al anular pago', {
          description: res.error || 'No se pudo anular el pago en Supabase.'
        });
      }
    } catch (err: any) {
      toast.error('Error', {
        description: err?.message || 'Error inesperado al anular el pago.'
      });
    } finally {
      setIsDeletingPago(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
      <div className="relative w-full max-w-4xl max-h-[90vh] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Expediente de Contrato: {contrato.codigo_contrato}
                </h2>
                <span className="text-xs text-slate-400">•</span>
                <span className="text-xs font-semibold text-slate-700">
                  Mz {lote?.manzana || '-'} Lt {lote?.numero_lote || '-'}
                </span>
                {isContado ? (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                    Liquidado
                  </span>
                ) : contrato.estado === 'DESISTIDO' ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                    <UserX className="w-3 h-3 text-slate-500" />
                    Desistido
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                    {contrato.estado}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Asesor: <span className="text-slate-700 font-medium">{contrato.asesor || 'Sin asesor asignado'}</span> • Periodo: {contrato.mes_contrato || 'N/D'}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs text-slate-700">
          {/* Multilot Selector Banner when client owns multiple lots */}
          {clientContracts.length > 1 && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Layers className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Lotes de este cliente ({clientContracts.length} contratos independientes):</span>
                </div>
                <span className="text-[11px] text-slate-500">
                  Seleccione un lote para ver su ficha y cuotas independientes
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {clientContracts.map(c => {
                  const isCurrent = String(c.id) === String(contrato.id) || c.codigo_contrato === contrato.codigo_contrato;
                  const cLote = c.lote || (c as any).lotes;
                  const cPagosCount = pagos.filter(p => String(p.contrato_id) === String(c.id) || p.codigo_contrato === c.codigo_contrato).length;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectContract(c)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-2 border ${
                        isCurrent
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900 border-slate-200'
                      }`}
                    >
                      <span className="font-mono font-bold">{c.codigo_contrato}</span>
                      <span className={isCurrent ? 'text-emerald-200' : 'text-slate-300'}>•</span>
                      <span>Mz {cLote?.manzana || '-'} Lt {cLote?.numero_lote || '-'}</span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                        isCurrent ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                        {cPagosCount} {cPagosCount === 1 ? 'pago' : 'pagos'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Top Dossier: Cliente + Lote */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Ficha del Cliente */}
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 text-slate-800 font-semibold text-xs">
                <div className="flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-500" />
                  <span>Datos del Propietario</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {clientContracts.length > 1 && (
                    <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {clientContracts.length} lotes adquiridos
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => isEditingCliente ? setIsEditingCliente(false) : handleStartEditCliente()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 rounded border border-slate-200 hover:border-emerald-200 transition-colors cursor-pointer"
                    title="Editar información de contacto y dirección"
                  >
                    <Edit2 className="w-3 h-3" />
                    <span>{isEditingCliente ? 'Cancelar' : 'Editar'}</span>
                  </button>
                </div>
              </div>

              {isEditingCliente ? (
                <form onSubmit={handleSaveCliente} className="space-y-2 pt-1">
                  <div>
                    <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Nombres y Apellidos</label>
                    <input
                      type="text"
                      disabled
                      value={cliente?.nombres_apellidos || ''}
                      className="w-full px-2 py-1 bg-slate-100 border border-slate-200 rounded text-xs text-slate-600 font-medium cursor-not-allowed"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-slate-500 block text-[10px] font-medium mb-0.5">DNI</label>
                      <input
                        type="text"
                        disabled
                        value={cliente?.dni || ''}
                        className="w-full px-2 py-1 bg-slate-100 border border-slate-200 rounded text-xs text-slate-600 font-mono cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Teléfono</label>
                      <input
                        type="text"
                        value={editForm.telefono}
                        onChange={(e) => setEditForm(prev => ({ ...prev, telefono: e.target.value }))}
                        placeholder="Ej. 987654321"
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Correo Electrónico</label>
                    <input
                      type="email"
                      value={editForm.correo}
                      onChange={(e) => setEditForm(prev => ({ ...prev, correo: e.target.value }))}
                      placeholder="correo@ejemplo.com"
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Dirección</label>
                    <input
                      type="text"
                      value={editForm.direccion}
                      onChange={(e) => setEditForm(prev => ({ ...prev, direccion: e.target.value }))}
                      placeholder="Calle / Av. / Mz y Lt"
                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Distrito</label>
                      <input
                        type="text"
                        value={editForm.distrito}
                        onChange={(e) => setEditForm(prev => ({ ...prev, distrito: e.target.value }))}
                        placeholder="Distrito"
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Provincia</label>
                      <input
                        type="text"
                        value={editForm.provincia}
                        onChange={(e) => setEditForm(prev => ({ ...prev, provincia: e.target.value }))}
                        placeholder="Provincia"
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                      />
                    </div>
                    <div>
                      <label className="text-slate-500 block text-[10px] font-medium mb-0.5">Departamento</label>
                      <input
                        type="text"
                        value={editForm.departamento}
                        onChange={(e) => setEditForm(prev => ({ ...prev, departamento: e.target.value }))}
                        placeholder="Dpto"
                        className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-xs text-slate-800 focus:outline-emerald-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsEditingCliente(false)}
                      disabled={isSavingCliente}
                      className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-800 rounded border border-slate-200 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={isSavingCliente}
                      className="inline-flex items-center gap-1 px-3 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3 h-3" />
                      <span>{isSavingCliente ? 'Guardando...' : 'Guardar'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <span className="text-slate-500 block text-[11px]">Nombres y Apellidos</span>
                    <span className="text-slate-900 font-semibold text-xs block">{cliente?.nombres_apellidos || 'Sin titular registrado'}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-slate-500 block text-[11px]">DNI</span>
                      <span className="text-slate-800 font-medium font-mono">{cliente?.dni || '-'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Teléfono</span>
                      {cliente?.telefono ? (
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-slate-800 font-medium">{cliente.telefono}</span>
                          <a
                            href={`https://wa.me/51${cliente.telefono.replace(/\D/g, '')}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-600 hover:text-emerald-700 transition-colors p-0.5"
                            title="Abrir WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      ) : (
                        <span className="text-slate-400 italic text-[11px]">No registrado</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[11px] mb-0.5">Correo Electrónico</span>
                    {cliente?.correo ? (
                      <div className="flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <a
                          href={`mailto:${cliente.correo}`}
                          className="text-emerald-700 hover:underline font-medium truncate block text-xs"
                          title="Enviar correo"
                        >
                          {cliente.correo}
                        </a>
                      </div>
                    ) : (
                      <span className="text-slate-400 italic text-[11px]">Sin correo registrado</span>
                    )}
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[11px] mb-0.5">Dirección y Ubicación</span>
                    {cliente?.direccion || cliente?.distrito ? (
                      <div className="flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                        <div className="text-slate-800 text-xs">
                          <span className="font-medium block">{cliente?.direccion || 'Sin dirección exacta'}</span>
                          {(cliente?.distrito || cliente?.provincia || cliente?.departamento) && (
                            <span className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Compass className="w-3 h-3 text-slate-400 shrink-0" />
                              {[cliente.distrito, cliente.provincia, cliente.departamento].filter(Boolean).join(' • ')}
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400 italic text-[11px]">Sin dirección registrada</span>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Ficha del Lote */}
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 text-slate-800 font-semibold text-xs">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Datos de este Inmueble</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold text-slate-600">
                    {contrato.codigo_contrato}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCambiarLoteModal(true)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:text-white bg-emerald-50 hover:bg-emerald-700 rounded border border-emerald-200 hover:border-emerald-700 transition-colors cursor-pointer"
                    title="Reasignar otro lote disponible a este contrato y liberar el lote actual"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                    <span>Cambiar Lote</span>
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="text-slate-500 block text-[11px]">Etapa</span>
                  <span className="text-slate-900 font-medium">Etapa {lote?.etapa ?? 1}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Manzana</span>
                  <span className="text-slate-900 font-bold text-emerald-800 font-mono">Mz {lote?.manzana || '-'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Lote</span>
                  <span className="text-slate-900 font-bold text-emerald-800 font-mono">Lt {lote?.numero_lote || '-'}</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-slate-500 block text-[11px]">Área</span>
                  <span className="text-slate-800 font-medium">{lote?.area_m2 ? `${lote.area_m2} m²` : 'N/D'}</span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Precio de Venta</span>
                  <span className="text-slate-800 font-medium">S/ {Number(contrato.precio_venta).toLocaleString('es-PE', { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2">
                <div>
                  <span className="text-slate-500 block text-[11px]">Modalidad</span>
                  <span className="text-slate-800 font-medium block mt-0.5">
                    {isContado ? 'Venta al Contado' : 'Crédito Directo'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Plan de Cuotas</span>
                  <span className="text-slate-800 font-medium block mt-0.5">
                    {isContado ? '1 cuota (Contado)' : `${contrato.cantidad_cuotas} cuotas`}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Resumen Financiero del Contrato */}
          <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
            <div>
              <span className="text-slate-500 block text-[11px]">Precio de Venta</span>
              <span className="text-sm font-semibold text-slate-900 block mt-0.5">
                S/ {Number(contrato.precio_venta).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Cuota Inicial</span>
              <span className="text-sm font-semibold text-slate-700 block mt-0.5">
                S/ {Number(contrato.monto_inicial).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Cantidad de Cuotas</span>
              <span className="text-sm font-semibold text-slate-700 block mt-0.5">
                {isContado ? '1 cuota' : `${contrato.cantidad_cuotas} cuotas`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Cuota Mensual</span>
              <span className="text-sm font-semibold text-slate-700 block mt-0.5">
                {isContado ? 'S/ 0.00' : `S/ ${Number(contrato.monto_cuota).toLocaleString('es-PE', { minimumFractionDigits: 2 })}`}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Saldo Pendiente</span>
              <span className={`text-sm font-semibold block mt-0.5 ${isContado ? 'text-emerald-700' : 'text-slate-900'}`}>
                {isContado ? 'S/ 0.00' : `S/ ${Number(contrato.saldo_financiar).toLocaleString('es-PE', { minimumFractionDigits: 2 })}`}
              </span>
            </div>
          </div>


          {/* Chronological Payment History Table */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 text-slate-500" />
                  <h3 className="font-semibold text-slate-800 text-xs">
                    Historial de Pagos de este Lote: Mz {lote?.manzana || '-'} Lt {lote?.numero_lote || '-'} ({contractPagos.length} pagos)
                  </h3>
                </div>
                <p className="text-[11px] text-slate-400">
                  Cuotas y abonos registrados exclusivamente para este contrato. Total abonado: <span className="font-medium text-emerald-700">S/ {totalAbonadoLote.toLocaleString('es-PE', { minimumFractionDigits: 2 })}</span>
                  {cuotasPrevias > 0 && (
                    <span className="text-slate-400"> • Cuotas 1 a {cuotasPrevias} registradas en historial previo</span>
                  )}
                </p>
              </div>
              <button
                onClick={handleOpenAbonar}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors cursor-pointer shadow-xs shrink-0 self-start sm:self-auto"
              >
                <Plus className="w-3 h-3" />
                <span>Registrar Pago en este Lote</span>
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-medium border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2">Fecha Pago</th>
                    <th className="px-3 py-2">Cuota / Mes</th>
                    <th className="px-3 py-2">Tipo</th>
                    <th className="px-3 py-2">N° Operación</th>
                    <th className="px-3 py-2">Canal</th>
                    <th className="px-3 py-2 text-right">Monto</th>
                    <th className="px-3 py-2 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {pagosConMeta.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-400 space-y-1">
                        <p className="font-semibold text-slate-600">
                          No hay pagos registrados para este lote específico ({contrato.codigo_contrato}: Mz {lote?.manzana || '-'} Lt {lote?.numero_lote || '-'}).
                        </p>
                        {clientContracts.length > 1 && (
                          <p className="text-[11px] text-slate-400">
                            Este cliente posee {clientContracts.length} lotes. Seleccione otro lote en la barra superior para revisar sus respectivos abonos.
                          </p>
                        )}
                      </td>
                    </tr>
                  ) : (
                    pagosConMeta.map(({ pago: p, meta }) => (
                      <tr key={p.id} className="hover:bg-slate-50/80">
                        <td className="px-3 py-1.5 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                          {p.fecha_pago}
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${meta.badgeStyle}`}>
                              {meta.cuotaLabel}
                            </span>
                            {meta.mesLabel && (
                              <span className="text-[11px] text-slate-600 font-medium">
                                {meta.mesLabel}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-1.5 font-medium text-slate-700 text-[11px] whitespace-nowrap">
                          {p.tipo_pago}
                        </td>
                        <td className="px-3 py-1.5 font-mono text-slate-600 text-[11px] whitespace-nowrap">
                          {p.numero_operacion || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-slate-600 whitespace-nowrap">
                          {p.metodo_pago || '—'}
                        </td>
                        <td className="px-3 py-1.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                          S/ {Number(p.monto).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-3 py-1.5 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              onClick={() => setActiveVoucher(p)}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                              title="Ver Comprobante Voucher"
                            >
                              <Eye className="w-3 h-3 text-slate-500" />
                              <span>Voucher</span>
                            </button>
                            <button
                              onClick={() => setPagoToDelete(p)}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[11px] font-medium text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
                              title="Anular pago y revertir cuota"
                            >
                              <Trash2 className="w-3 h-3 text-rose-600" />
                              <span>Anular</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            {contrato.estado === 'DESISTIDO' ? (
              <button
                type="button"
                onClick={() => setShowReactivarModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 transition-colors cursor-pointer shadow-2xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reactivar Contrato</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowDesistirModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-700 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors cursor-pointer"
              >
                <UserX className="w-3.5 h-3.5" />
                <span>Desistir Cliente / Contrato</span>
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors cursor-pointer shadow-xs"
          >
            Cerrar
          </button>
        </div>
      </div>

      {/* Desistir Cliente Modal */}
      <DesistirClienteModal
        isOpen={showDesistirModal}
        onClose={() => setShowDesistirModal(false)}
        target={contrato}
        onSuccess={() => {
          setContrato(prev => prev ? { ...prev, estado: 'DESISTIDO' } : null);
        }}
      />

      {/* Reactivar Cliente Modal */}
      <ReactivarClienteModal
        isOpen={showReactivarModal}
        onClose={() => setShowReactivarModal(false)}
        target={contrato}
        onSuccess={() => {
          setContrato(prev => prev ? { ...prev, estado: 'ACTIVO' } : null);
        }}
      />

      {/* Cambiar Lote Modal */}
      <CambiarLoteModal
        isOpen={showCambiarLoteModal}
        onClose={() => setShowCambiarLoteModal(false)}
        contrato={contrato}
        onSuccess={(updated) => {
          setContrato(updated);
          setSelectedContractDetail(updated);
        }}
      />

      {/* Confirmation Modal to Anular / Eliminar Pago */}
      {pagoToDelete && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="relative w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-rose-50/50">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-600">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Anular y Eliminar Pago
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Reversión de cuota en contrato {contrato.codigo_contrato}
                  </p>
                </div>
              </div>
              <button
                onClick={() => !isDeletingPago && setPagoToDelete(null)}
                disabled={isDeletingPago}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-2">
                {(() => {
                  const delMeta = pagosConMeta.find(item => String(item.pago.id) === String(pagoToDelete.id))?.meta;
                  if (!delMeta) return null;
                  return (
                    <div className="flex justify-between items-center text-slate-600">
                      <span>Cuota / Periodo:</span>
                      <span className="font-semibold text-slate-900">
                        {delMeta.cuotaLabel}{delMeta.mesLabel ? ` • ${delMeta.mesLabel}` : ''}
                      </span>
                    </div>
                  );
                })()}
                <div className="flex justify-between items-center text-slate-600">
                  <span>N° Operación:</span>
                  <span className="font-mono font-bold text-slate-900">{pagoToDelete.numero_operacion || 'S/N'}</span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>Monto Abonado:</span>
                  <span className="font-bold text-emerald-700 text-sm">
                    S/ {Number(pagoToDelete.monto).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>Fecha:</span>
                  <span className="text-slate-800">{pagoToDelete.fecha_pago}</span>
                </div>
                <div className="flex justify-between items-center text-slate-600">
                  <span>Canal:</span>
                  <span className="font-semibold text-slate-800">{pagoToDelete.metodo_pago}</span>
                </div>
              </div>

              <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-900 text-[11px] leading-relaxed space-y-1">
                <div className="font-semibold flex items-center gap-1.5 text-amber-800">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>Impacto directo en este contrato:</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-amber-800/90 pl-1">
                  <li>Se eliminará el abono de la base de datos de Supabase.</li>
                  <li>Se <b>restará la cuota pagada</b> de este cliente.</li>
                  <li>Se <b>restaurará la deuda pendiente</b> por S/ {Number(pagoToDelete.monto).toLocaleString('es-PE', { minimumFractionDigits: 2 })}.</li>
                </ul>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPagoToDelete(null)}
                  disabled={isDeletingPago}
                  className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-lg border border-slate-200 text-xs font-medium cursor-pointer transition-colors disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeletePago}
                  disabled={isDeletingPago}
                  className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-medium rounded-lg text-xs flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingPago ? 'Anulando...' : 'Sí, Anular Pago'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
