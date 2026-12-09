import React, { useState, useMemo, useEffect } from 'react';
import { Contrato, Lote } from '../../types/database';
import { useData } from '../../context/DataContext';
import { sortLotesOfficial } from '../../utils/lotesOrder';
import { toast } from 'sonner';
import {
  X,
  ArrowLeftRight,
  Search,
  Building2,
  Check,
  AlertCircle,
  Loader2,
  ArrowRight
} from 'lucide-react';

interface CambiarLoteModalProps {
  isOpen: boolean;
  onClose: () => void;
  contrato: Contrato;
  onSuccess: (updatedContrato: Contrato) => void;
}

export const CambiarLoteModal: React.FC<CambiarLoteModalProps> = ({
  isOpen,
  onClose,
  contrato,
  onSuccess
}) => {
  const { lotes, cobranzas, cambiarLoteContrato } = useData();

  const [etapaFilter, setEtapaFilter] = useState<'ALL' | 1 | 2>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedNewLote, setSelectedNewLote] = useState<Lote | null>(null);
  const [actualizarFinanzas, setActualizarFinanzas] = useState(false);
  const [nuevoPrecioVenta, setNuevoPrecioVenta] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  const currentLoteObj = useMemo(() => {
    const fromInventory = lotes.find(l => String(l.id) === String(contrato.lote_id));
    if (fromInventory) return fromInventory;
    const cl = contrato.lote || (contrato as any).lotes;
    return cl
      ? {
          id: contrato.lote_id,
          etapa: cl.etapa ?? 1,
          manzana: cl.manzana || '-',
          numero_lote: cl.numero_lote || '-',
          area_m2: cl.area_m2 || 0,
          precio_lista: cl.precio_lista || contrato.precio_venta,
          referencia: cl.referencia || 'ESTANDAR',
          estado: cl.estado || 'VENDIDO'
        }
      : null;
  }, [lotes, contrato]);

  const matchCobranza = useMemo(
    () =>
      (cobranzas || []).find(
        c =>
          c.codigo_contrato === contrato.codigo_contrato ||
          String(c.contrato_id) === String(contrato.id)
      ),
    [cobranzas, contrato]
  );

  // Reset modal state when opened
  useEffect(() => {
    if (isOpen) {
      setEtapaFilter('ALL');
      setSearchTerm('');
      setSelectedNewLote(null);
      setActualizarFinanzas(false);
      setNuevoPrecioVenta('');
    }
  }, [isOpen, contrato.id]);

  // Pre-fill suggested price when selecting a new lot
  useEffect(() => {
    if (selectedNewLote) {
      setNuevoPrecioVenta(String(selectedNewLote.precio_lista || contrato.precio_venta));
    }
  }, [selectedNewLote, contrato.precio_venta]);

  // Available lots sorted in official manzana & lot order
  const availableLotes = useMemo(() => {
    const filtered = lotes.filter(l => {
      if (String(l.id) === String(contrato.lote_id)) return false;
      if (l.estado !== 'DISPONIBLE') return false;
      if (etapaFilter !== 'ALL' && Number(l.etapa) !== etapaFilter) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const combined = `mz ${l.manzana} lt ${l.numero_lote} ${l.manzana} ${l.numero_lote} ${l.referencia || ''} ${l.area_m2}`.toLowerCase();
        const compact = `${l.manzana}${l.numero_lote}`.toLowerCase();
        const compactDash = `${l.manzana}-${l.numero_lote}`.toLowerCase();
        if (!combined.includes(q) && !compact.includes(q) && !compactDash.includes(q)) {
          return false;
        }
      }
      return true;
    });

    return sortLotesOfficial(filtered);
  }, [lotes, contrato.lote_id, etapaFilter, searchTerm]);

  // Financial recalculation preview when actualizarFinanzas is enabled
  const financePreview = useMemo(() => {
    const isContado = contrato.forma_compra === 'CONTADO' || contrato.estado === 'LIQUIDADO';
    const parsedPrecio = parseFloat(nuevoPrecioVenta) || Number(contrato.precio_venta || 0);
    const inicial = Number(contrato.monto_inicial || 0);
    const totalCuotas = Number(contrato.cantidad_cuotas || matchCobranza?.total_cuotas || 0);
    const cuotasPagadas = Number(matchCobranza?.cuotas_pagadas ?? contrato.cuotas_pagadas_base ?? 0);
    const cuotasRestantes = Math.max(1, totalCuotas - cuotasPagadas);
    const nuevoSaldo = isContado ? 0 : Math.max(0, Math.round((parsedPrecio - inicial) * 100) / 100);
    const nuevaCuota = isContado || totalCuotas <= 0
      ? 0
      : Math.round((nuevoSaldo / totalCuotas) * 100) / 100;

    return {
      isContado,
      parsedPrecio: Math.round(parsedPrecio * 100) / 100,
      nuevoSaldo,
      nuevaCuota,
      totalCuotas,
      cuotasPagadas,
      cuotasRestantes
    };
  }, [nuevoPrecioVenta, contrato, matchCobranza]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (!selectedNewLote) {
      toast.error('Seleccione el nuevo lote disponible');
      return;
    }

    if (actualizarFinanzas && (isNaN(financePreview.parsedPrecio) || financePreview.parsedPrecio <= 0)) {
      toast.error('Ingrese un precio de venta válido');
      return;
    }

    setIsSaving(true);
    try {
      const res = await cambiarLoteContrato({
        contratoId: contrato.id,
        oldLoteId: contrato.lote_id,
        newLote: selectedNewLote,
        contratoEstado: contrato.estado,
        actualizarFinanzas,
        nuevoPrecioVenta: actualizarFinanzas ? financePreview.parsedPrecio : undefined,
        nuevoSaldoFinanciar: actualizarFinanzas ? financePreview.nuevoSaldo : undefined,
        nuevoMontoCuota: actualizarFinanzas ? financePreview.nuevaCuota : undefined
      });

      if (res.success) {
        const newLoteEstado = contrato.estado === 'DESISTIDO' ? 'DESISTIDO' : 'VENDIDO';
        const updatedNewLote: Lote = { ...selectedNewLote, estado: newLoteEstado };
        const updatedContrato: Contrato = {
          ...contrato,
          lote_id: Number(selectedNewLote.id),
          lote: updatedNewLote,
          lotes: {
            etapa: updatedNewLote.etapa,
            manzana: updatedNewLote.manzana,
            numero_lote: updatedNewLote.numero_lote,
            area_m2: updatedNewLote.area_m2
          },
          ...(actualizarFinanzas
            ? {
                precio_venta: financePreview.parsedPrecio,
                saldo_financiar: financePreview.nuevoSaldo,
                monto_cuota: financePreview.nuevaCuota
              }
            : {})
        };

        toast.success('Cambio de lote aplicado', {
          description: `Contrato ${contrato.codigo_contrato} reasignado a Mz ${selectedNewLote.manzana} Lt ${selectedNewLote.numero_lote}. El lote anterior volvió a DISPONIBLE.`
        });
        onSuccess(updatedContrato);
        onClose();
      } else {
        toast.error('No se pudo cambiar el lote', {
          description: res.error || 'Ocurrió un error al actualizar en Supabase.'
        });
      }
    } catch (err: any) {
      toast.error('Error inesperado', {
        description: err?.message || 'No se pudo completar el cambio de lote.'
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="relative w-full max-w-2xl max-h-[90vh] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shadow-xs">
              <ArrowLeftRight className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Cambiar Lote del Contrato {contrato.codigo_contrato}
              </h3>
              <p className="text-[11px] text-slate-500">
                Reasigna el inmueble al cliente y actualiza automáticamente el inventario
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isSaving && onClose()}
            disabled={isSaving}
            className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {/* Current vs Selected Lot Comparison */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-2.5">
            {/* Current Lot */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Lote Actual
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-700 text-white">
                  Pasará a DISPONIBLE
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900">
                Mz {currentLoteObj?.manzana || '-'} Lt {currentLoteObj?.numero_lote || '-'}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Etapa {currentLoteObj?.etapa ?? 1} · {currentLoteObj?.area_m2 || 0} m² · S/{' '}
                {Number(contrato.precio_venta || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
              </div>
            </div>

            <div className="hidden sm:flex items-center justify-center text-slate-400">
              <ArrowRight className="w-4 h-4" />
            </div>

            {/* New Selected Lot */}
            <div
              className={`p-3 rounded-xl border transition-colors ${
                selectedNewLote
                  ? 'bg-emerald-50/50 border-emerald-400'
                  : 'bg-slate-50/50 border-dashed border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Nuevo Lote
                </span>
                {selectedNewLote && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-700 text-white">
                    Pasará a VENDIDO
                  </span>
                )}
              </div>
              {selectedNewLote ? (
                <>
                  <div className="text-sm font-bold text-emerald-800">
                    Mz {selectedNewLote.manzana} Lt {selectedNewLote.numero_lote}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    Etapa {selectedNewLote.etapa} · {selectedNewLote.area_m2} m² · S/{' '}
                    {Number(selectedNewLote.precio_lista || 0).toLocaleString('es-PE', {
                      minimumFractionDigits: 2
                    })}
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-400 italic py-1.5">
                  Seleccione un lote disponible abajo
                </div>
              )}
            </div>
          </div>

          {/* Lot Picker Search & Etapa Filter */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  placeholder="Buscar lote disponible (ej. A 10, Mz B, N', parque...)"
                  className="w-full pl-8 pr-8 py-2 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 shrink-0">
                {(['ALL', 1, 2] as const).map(et => (
                  <button
                    key={String(et)}
                    type="button"
                    onClick={() => setEtapaFilter(et)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${
                      etapaFilter === et
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {et === 'ALL' ? 'Todas' : `Etapa ${et}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
              <span>
                Mostrando <b className="text-slate-800">{availableLotes.length}</b> lotes disponibles
              </span>
              <span>Clic en un lote para seleccionarlo</span>
            </div>

            {/* Available Lots List */}
            <div className="border border-slate-200 rounded-xl overflow-hidden max-h-56 overflow-y-auto divide-y divide-slate-100">
              {availableLotes.length === 0 ? (
                <div className="py-8 text-center text-slate-400">
                  <Building2 className="w-6 h-6 mx-auto text-slate-300 mb-1.5" />
                  <p className="text-xs font-medium text-slate-600">
                    No se encontraron lotes disponibles con ese filtro
                  </p>
                </div>
              ) : (
                availableLotes.slice(0, 150).map(l => {
                  const isSelected = selectedNewLote && String(selectedNewLote.id) === String(l.id);
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSelectedNewLote(l)}
                      className={`w-full px-3.5 py-2 flex items-center justify-between text-left transition-colors cursor-pointer ${
                        isSelected ? 'bg-emerald-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                            isSelected
                              ? 'bg-emerald-700 border-emerald-700 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3" />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">
                              Mz {l.manzana} Lt {l.numero_lote}
                            </span>
                            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                              Etapa {l.etapa}
                            </span>
                            {l.referencia && l.referencia !== 'ESTANDAR' && (
                              <span className="text-[10px] font-medium text-emerald-700 truncate">
                                {l.referencia}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {l.area_m2} m²
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0 pl-2">
                        <span className="font-bold text-slate-900 block">
                          S/ {Number(l.precio_lista || 0).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[10px] font-semibold text-emerald-700">
                          Disponible
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
              {availableLotes.length > 150 && (
                <div className="px-3 py-2 text-center text-[11px] text-slate-400 bg-slate-50">
                  Mostrando los primeros 150 lotes. Use el buscador para filtrar por manzana o lote.
                </div>
              )}
            </div>
          </div>

          {/* Optional Financial Recalculation */}
          {selectedNewLote && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="font-semibold text-slate-800 block">
                    Ajustar precio y cuota mensual al nuevo lote
                  </span>
                  <span className="text-[11px] text-slate-500 block mt-0.5">
                    Déjalo desactivado si solo seleccionaste mal el lote y quieres mantener el mismo precio y cuota actual.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={actualizarFinanzas}
                  onChange={e => setActualizarFinanzas(e.target.checked)}
                  className="w-4 h-4 mt-0.5 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer shrink-0"
                />
              </label>

              {actualizarFinanzas && (
                <div className="pt-2.5 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                      Nuevo Precio Venta (S/)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={nuevoPrecioVenta}
                      onChange={e => setNuevoPrecioVenta(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Nuevo Saldo a Financiar
                    </span>
                    <div className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-800">
                      S/ {financePreview.nuevoSaldo.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <span className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Nueva Cuota ({financePreview.totalCuotas} cuotas)
                    </span>
                    <div className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-bold text-emerald-700">
                      S/ {financePreview.nuevaCuota.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Info Note */}
          <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              El historial de pagos, cuotas pagadas y datos del titular se conservarán intactos en el contrato <b>{contrato.codigo_contrato}</b>; únicamente se reasignará el lote y se actualizará el estado de ambos lotes en el inventario.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={isSaving || !selectedNewLote}
            className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Cambiando lote...</span>
              </>
            ) : (
              <>
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Confirmar Cambio de Lote</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
