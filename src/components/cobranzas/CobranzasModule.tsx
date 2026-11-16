import React, { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { useCompany } from '../../context/CompanyContext';
import { ControlCobranza, Contrato, EstadoContrato } from '../../types/database';
import { calcularMora, nivelMora, MoraInfo, calcularEstadoCobranza } from '../../utils/mora';
import { 
  Search,
  Eye, 
  Download, 
  CreditCard, 
  MessageCircle, 
  ChevronLeft, 
  ChevronRight, 
  AlertTriangle, 
  CheckCircle2, 
  Clock, 
  Building2,
  Calendar,
  UserPlus,
  Wallet,
  Users,
  Hourglass,
  FileSpreadsheet,
  X,
  RotateCcw,
  UserX,
  Filter,
  MapPin,
  UserCheck,
  Layers
} from 'lucide-react';
import { ReporteCuotasVencidasModal } from './ReporteCuotasVencidasModal';
import { DesistirClienteModal } from './DesistirClienteModal';
import { ReactivarClienteModal } from './ReactivarClienteModal';

export const CobranzasModule: React.FC = () => {
  const { 
    cobranzas: rawCobranzas, 
    setSelectedContractForPayment, 
    loading, 
    setIsNuevoClienteModalOpen, 
    pagos = [],
    contratos = [],
    setSelectedContractDetail,
    clientes = [],
    lotes = []
  } = useData();

  // Helper to extract year from month string or payment date
  const extractAnio = (mesContrato?: string, primerPago?: string): string => {
    if (mesContrato) {
      const match = mesContrato.match(/\b(20\d\d)\b/);
      if (match) return match[1];
    }
    if (primerPago) {
      const match = primerPago.match(/^(20\d\d)/);
      if (match) return match[1];
    }
    return '2024';
  };

  // Enrich every contract with dynamic real-time overdue info, authoritative contract status, and independent searchable fields
  const cobranzas = useMemo(() => {
    const ctrMap = new Map<string, Contrato>();
    (contratos || []).forEach(ct => {
      if (ct.id) ctrMap.set(String(ct.id), ct);
      if (ct.codigo_contrato) ctrMap.set(ct.codigo_contrato.trim(), ct);
    });

    const loteMap = new Map<string, any>();
    (lotes || []).forEach(l => {
      if (l.id) loteMap.set(String(l.id), l);
      const key = `${(l.manzana || '').toUpperCase().trim()}-${String(l.numero_lote || '').trim()}`;
      loteMap.set(key, l);
    });

    return rawCobranzas.map(c => {
      const matchedCtr = ctrMap.get(String(c.contrato_id)) || ctrMap.get(String(c.codigo_contrato || '').trim());
      const realEstado = (matchedCtr?.estado || c.estado || 'ACTIVO') as EstadoContrato;
      const isDesistido = realEstado === 'DESISTIDO';
      const isLiquidado = realEstado === 'LIQUIDADO' || c.saldo_restante === 0;

      const cWithReal: ControlCobranza = {
        ...c,
        estado: realEstado,
        estado_cobranza: isDesistido ? 'DESISTIDO' : (isLiquidado ? 'LIQUIDADO' : c.estado_cobranza)
      };

      const mora = calcularMora(cWithReal);
      const liveEstado = calcularEstadoCobranza(cWithReal, mora);

      const loteKey = `${(c.manzana || '').toUpperCase().trim()}-${String(c.numero_lote || '').trim()}`;
      const matchedLote = (matchedCtr?.lote_id && loteMap.get(String(matchedCtr.lote_id))) || 
                          loteMap.get(loteKey) || 
                          matchedCtr?.lote || 
                          (matchedCtr as any)?.lotes;
      const area_m2 = Number(matchedLote?.area_m2 || 0);
      const asesor = matchedCtr?.asesor || '';
      const mes_contrato = matchedCtr?.mes_contrato || '';
      const anio = extractAnio(mes_contrato, c.fecha_primer_pago);

      return {
        ...cWithReal,
        estado_cobranza: liveEstado,
        mora,
        asesor,
        mes_contrato,
        anio,
        area_m2
      };
    });
  }, [rawCobranzas, contratos, lotes]);

  type CobranzaConMora = ControlCobranza & { 
    mora: MoraInfo;
    asesor: string;
    mes_contrato: string;
    anio: string;
    area_m2: number;
  };

  const [sortBy, setSortBy] = useState<string>('CONTRATO');
  const { buildWhatsAppMessage } = useCompany();

  // Filters & General Search
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEstado, setSelectedEstado] = useState<string>('ALL');
  const [selectedCuotasVencidas, setSelectedCuotasVencidas] = useState<string>('ALL');
  const [mostrarDesistidos, setMostrarDesistidos] = useState<boolean>(true);
  const [isReporteModalOpen, setIsReporteModalOpen] = useState(false);
  const [reporteInitialCuotas, setReporteInitialCuotas] = useState(3);

  // Buscadores independientes (Asesor, Manzana, Periodo/Mes, Año, Metraje)
  const [searchAsesor, setSearchAsesor] = useState('');
  const [searchManzana, setSearchManzana] = useState('');
  const [searchMes, setSearchMes] = useState('');
  const [searchAnio, setSearchAnio] = useState('');
  const [searchMetraje, setSearchMetraje] = useState('');

  // Modals for Desistir & Reactivar
  const [contratoToDesistir, setContratoToDesistir] = useState<ControlCobranza | null>(null);
  const [contratoToReactivar, setContratoToReactivar] = useState<ControlCobranza | null>(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Filtered cobranzas
  const filteredCobranzas = useMemo<CobranzaConMora[]>(() => {
    let list = cobranzas.filter((c) => {
      // 1. Buscador General (DNI, Nombre, Contrato)
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchDni = c.dni?.toLowerCase().includes(q);
        const matchNombre = c.propietario?.toLowerCase().includes(q);
        const matchContrato = c.codigo_contrato?.toLowerCase().includes(q);
        if (!matchDni && !matchNombre && !matchContrato) return false;
      }

      // 2. Buscador Independiente Asesor
      if (searchAsesor.trim()) {
        const q = searchAsesor.toLowerCase().trim();
        const asesorStr = (c.asesor || '').toLowerCase();
        if (!asesorStr.includes(q)) return false;
      }

      // 3. Buscador Independiente Manzana (búsqueda de texto)
      if (searchManzana.trim()) {
        const q = searchManzana.toLowerCase().replace(/^(mz|manzana)\.?\s*/i, '').trim();
        const mzVal = (c.manzana || '').toLowerCase().trim();
        if (q && !mzVal.includes(q)) return false;
      }

      // 4. Buscador Independiente Periodo o mes de contrato
      if (searchMes.trim()) {
        const q = searchMes.toLowerCase().trim();
        const mesStr = (c.mes_contrato || '').toLowerCase();
        if (!mesStr.includes(q)) return false;
      }

      // 5. Buscador Independiente Año
      if (searchAnio.trim()) {
        const q = searchAnio.trim();
        const anioStr = String(c.anio || '');
        if (!anioStr.includes(q)) return false;
      }

      // 6. Buscador Independiente Metraje (m²)
      if (searchMetraje.trim()) {
        const q = searchMetraje.toLowerCase().replace(/m2|m²|\s/g, '').trim();
        const areaStr = String(c.area_m2 || '');
        if (q && !areaStr.includes(q)) return false;
      }

      // Desistidos visibility filter
      const isDesistido = c.estado === 'DESISTIDO' || c.estado_cobranza === 'DESISTIDO';
      if (!mostrarDesistidos && selectedEstado !== 'DESISTIDO' && isDesistido) {
        return false;
      }

      // Estado / Situación
      if (selectedEstado !== 'ALL') {
        if (selectedEstado === 'AL DIA') {
          if (c.estado_cobranza !== 'AL DIA') return false;
        } else if (selectedEstado === 'POR VENCER') {
          if (c.estado_cobranza !== 'POR VENCER' && c.estado_cobranza !== 'VENCE HOY') return false;
        } else if (selectedEstado === 'EN MORA') {
          if (c.estado_cobranza !== 'EN MORA') return false;
        } else if (selectedEstado === 'LIQUIDADO') {
          if (c.estado_cobranza !== 'LIQUIDADO' && c.saldo_restante !== 0) return false;
        } else if (selectedEstado === 'DESISTIDO') {
          if (!isDesistido) return false;
        }
      }

      // Cuotas Vencidas Filter
      if (selectedCuotasVencidas !== 'ALL') {
        const minVenc = parseInt(selectedCuotasVencidas, 10);
        if (minVenc === 0) {
          if (c.mora.cuotasVencidas > 0) return false;
        } else {
          if (c.mora.cuotasVencidas < minVenc) return false;
        }
      }

      return true;
    });

    if (sortBy === 'MORA_CUOTAS') {
      list = [...list].sort((a, b) => b.mora.cuotasVencidas - a.mora.cuotasVencidas || b.mora.montoVencido - a.mora.montoVencido);
    } else if (sortBy === 'MORA_MONTO') {
      list = [...list].sort((a, b) => b.mora.montoVencido - a.mora.montoVencido);
    } else if (sortBy === 'MORA_DIAS') {
      list = [...list].sort((a, b) => b.mora.diasAtraso - a.mora.diasAtraso);
    }
    return list;
  }, [
    cobranzas, 
    searchTerm, 
    searchAsesor, 
    searchManzana, 
    searchMes, 
    searchAnio, 
    searchMetraje, 
    selectedEstado, 
    selectedCuotasVencidas, 
    mostrarDesistidos, 
    sortBy
  ]);

  // Mora KPIs over the complete portfolio
  const moraStats = useMemo(() => {
    const enMora = cobranzas.filter(c => c.mora.cuotasVencidas > 0 && c.estado !== 'DESISTIDO' && c.estado_cobranza !== 'DESISTIDO');
    const desistidos = cobranzas.filter(c => c.estado === 'DESISTIDO' || c.estado_cobranza === 'DESISTIDO').length;
    return {
      contratos: enMora.length,
      cuotas: enMora.reduce((s, c) => s + c.mora.cuotasVencidas, 0),
      monto: enMora.reduce((s, c) => s + c.mora.montoVencido, 0),
      graves: enMora.filter(c => c.mora.cuotasVencidas >= 4).length,
      desistidos
    };
  }, [cobranzas]);

  // Paginated records
  const totalPages = Math.ceil(filteredCobranzas.length / pageSize) || 1;
  const paginatedCobranzas = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCobranzas.slice(start, start + pageSize);
  }, [filteredCobranzas, currentPage, pageSize]);

  // Map latest payment per contract for instant lookup
  const latestPagoMap = useMemo(() => {
    const map = new Map<string, any>();
    if (!pagos || pagos.length === 0) return map;
    const sorted = [...pagos].sort((a, b) => (b.fecha_pago || '').localeCompare(a.fecha_pago || ''));
    for (const p of sorted) {
      if (p.contrato_id && !map.has(String(p.contrato_id))) {
        map.set(String(p.contrato_id), p);
      }
      if (p.codigo_contrato && !map.has(p.codigo_contrato)) {
        map.set(p.codigo_contrato, p);
      }
    }
    return map;
  }, [pagos]);

  // Helper to determine the last payment made by the client (cuota #, month/period, and actual payment date)
  const MESES_COMPLETOS = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ];

  const getUltimoPagoInfo = (c: ControlCobranza) => {
    const cuotasPagadas = Number(c.cuotas_pagadas || 0);
    const isLiquidado = c.estado_cobranza === 'LIQUIDADO' || Number(c.saldo_restante) <= 0;
    const latestPago = latestPagoMap.get(c.codigo_contrato) || latestPagoMap.get(String(c.contrato_id));

    if (cuotasPagadas <= 0) {
      const hasInicial = Number(c.monto_inicial || 0) > 0;
      return {
        hasPaidCuotas: false,
        numeroCuota: 0,
        mesNombre: '',
        textoCuota: hasInicial ? 'Solo Cuota Inicial' : 'Sin cuotas pagadas',
        mesOFecha: hasInicial ? `Inicial: S/ ${Number(c.monto_inicial).toLocaleString('es-PE', { minimumFractionDigits: 2 })}` : 'Pendiente 1ra cuota',
        fechaReal: latestPago?.fecha_pago || null,
        montoReal: latestPago?.monto || null,
        metodoPago: latestPago?.metodo_pago || null,
        isLiquidado: false
      };
    }

    // Determine the scheduled month for the last paid installment (cuota #cuotasPagadas)
    let cuotaDate: Date | null = null;
    
    // 1. Calculate from fecha_primer_pago
    if (c.fecha_primer_pago) {
      const parts = c.fecha_primer_pago.split('T')[0].split('-').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        const y = parts[0];
        const m = parts[1] - 1 + (cuotasPagadas - 1);
        const anchorDay = parts[2];
        const lastDayOfMonth = new Date(y, m + 1, 0).getDate();
        cuotaDate = new Date(y, m, Math.min(anchorDay, lastDayOfMonth));
      }
    }

    // 2. If fecha_primer_pago is not available, calculate backwards from proximo_vencimiento
    if (!cuotaDate && c.proximo_vencimiento) {
      const parts = c.proximo_vencimiento.split('T')[0].split('-').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        const proxNum = Number(c.proximo_numero_cuota) || (cuotasPagadas + 1);
        const diffCuotas = Math.max(1, proxNum - cuotasPagadas);
        const y = parts[0];
        const m = parts[1] - 1 - diffCuotas;
        const anchorDay = parts[2];
        const lastDayOfMonth = new Date(y, m + 1, 0).getDate();
        cuotaDate = new Date(y, m, Math.min(anchorDay, lastDayOfMonth));
      }
    }

    const mesNombre = cuotaDate 
      ? `${MESES_COMPLETOS[cuotaDate.getMonth()]} ${cuotaDate.getFullYear()}` 
      : '';

    return {
      hasPaidCuotas: true,
      numeroCuota: cuotasPagadas,
      mesNombre,
      textoCuota: `Cuota #${cuotasPagadas}`,
      mesOFecha: mesNombre ? `Mes de ${mesNombre}` : '',
      fechaReal: latestPago?.fecha_pago || null,
      montoReal: latestPago?.monto || null,
      metodoPago: latestPago?.metodo_pago || null,
      isLiquidado
    };
  };

  // Format Due Date
  const formatDueDate = (dateStr?: string) => {
    if (!dateStr) return '-';
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Set', 'Oct', 'Nov', 'Dic'];
        const mIdx = parseInt(parts[1], 10) - 1;
        return `${parts[2]} de ${months[mIdx] || parts[1]} de ${parts[0]}`;
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  // Export to Excel / CSV with UTF-8 BOM
  const handleExportCSV = () => {
    const headers = [
      'Código Contrato',
      'DNI Titular',
      'Propietario',
      'Teléfono',
      'Etapa',
      'Manzana',
      'Lote',
      'Precio Venta (S/)',
      'Monto Inicial (S/)',
      'Total Cuotas',
      'Cuota Mensual (S/)',
      'Cuotas Pagadas',
      'Última Cuota Pagada',
      'Mes / Periodo Último Pago',
      'Fecha Último Pago Registrado',
      'Cuotas Pendientes',
      'Saldo Restante (S/)',
      'Próxima Cuota N°',
      'Próximo Vencimiento',
      'Cuotas Vencidas',
      'N° Cuotas Vencidas',
      'Monto Vencido (S/)',
      'Días de Atraso',
      'Estado Cobranza'
    ];

    const rows = filteredCobranzas.map(c => {
      const pInfo = getUltimoPagoInfo(c);
      return [
        `"${c.codigo_contrato}"`,
        `"${c.dni}"`,
        `"${c.propietario}"`,
        `"${c.telefono}"`,
        c.etapa,
        `"${c.manzana}"`,
        `"${c.numero_lote}"`,
        c.precio_venta,
        c.monto_inicial,
        c.total_cuotas,
        c.monto_cuota,
        c.cuotas_pagadas,
        `"${pInfo.hasPaidCuotas ? `Cuota #${pInfo.numeroCuota}` : pInfo.textoCuota}"`,
        `"${pInfo.mesNombre || pInfo.mesOFecha}"`,
        `"${pInfo.fechaReal || 'N/D'}"`,
        c.cuotas_pendientes,
        c.saldo_restante,
        c.proximo_numero_cuota,
        `"${c.proximo_vencimiento}"`,
        c.mora.cuotasVencidas,
        `"${c.mora.numerosCuotas.join(' - ')}"`,
        c.mora.montoVencido.toFixed(2),
        c.mora.diasAtraso,
        `"${c.estado_cobranza || (c.saldo_restante === 0 ? 'LIQUIDADO' : 'AL DIA')}"`
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Padron_Cobranzas_Ecosol_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // WhatsApp reminder message builder
  const getWhatsAppUrl = (c: ControlCobranza) => {
    const cleanPhone = (c.telefono || '').replace(/[^0-9]/g, '');
    const phone = cleanPhone.length === 9 ? `51${cleanPhone}` : cleanPhone;
    const msg = buildWhatsAppMessage({
      cliente: c.propietario,
      cuota: c.proximo_numero_cuota || (c.cuotas_pagadas + 1),
      monto: Number(c.monto_cuota).toLocaleString('es-PE', { minimumFractionDigits: 2 }),
      manzana: c.manzana,
      lote: c.numero_lote,
      contrato: c.codigo_contrato,
      fecha: formatDueDate(c.proximo_vencimiento)
    });
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
  };

  // Overdue (mora) cell: cuotas vencidas, monto adeudado y días de atraso
  const renderMoraCell = (c: CobranzaConMora) => {
    const { cuotasVencidas, montoVencido, diasAtraso, numerosCuotas } = c.mora;
    const nivel = nivelMora(cuotasVencidas);
    if (!nivel) {
      return <span className="text-[11px] text-slate-400">Sin deuda vencida</span>;
    }
    const styles = {
      leve: 'bg-amber-50 text-amber-700 border-amber-200',
      moderada: 'bg-orange-50 text-orange-700 border-orange-200',
      grave: 'bg-rose-50 text-rose-700 border-rose-200'
    }[nivel];
    const rango = numerosCuotas.length > 1
      ? `Cuotas #${numerosCuotas[0]} a #${numerosCuotas[numerosCuotas.length - 1]}`
      : `Cuota #${numerosCuotas[0]}`;
    return (
      <div title={rango}>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${styles}`}>
          <AlertTriangle className="w-3 h-3" />
          Debe {cuotasVencidas} {cuotasVencidas === 1 ? 'cuota' : 'cuotas'}
        </span>
        <div className="text-[11px] font-semibold text-rose-600 mt-1">
          S/ {montoVencido.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="text-[10px] text-slate-400">
          {diasAtraso} {diasAtraso === 1 ? 'día' : 'días'} de atraso • {rango}
        </div>
      </div>
    );
  };

  // Status badge with capsule pills like the reference system
  const renderEstadoBadge = (c: ControlCobranza & { mora?: MoraInfo }) => {
    const isLiquidado = c.estado_cobranza === 'LIQUIDADO' || c.estado === 'LIQUIDADO' || Number(c.saldo_restante) <= 0 || Number(c.cuotas_pendientes) <= 0;
    if (isLiquidado) {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-blue-100/70 text-blue-700 border border-blue-300/60 shadow-xs">
          <CheckCircle2 className="w-3 h-3" />
          <span>Liquidado</span>
        </span>
      );
    }

    if (c.estado === 'DESISTIDO' || c.estado_cobranza === 'DESISTIDO') {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-slate-100 text-slate-500 border border-slate-300/60 shadow-xs">
          <UserX className="w-3 h-3 text-slate-400" />
          <span>Desistido</span>
        </span>
      );
    }

    const est = c.estado_cobranza || 'AL DIA';
    const cuotasVencidas = c.mora?.cuotasVencidas || 0;

    // OVERDUE: Cuota vencida
    if (est === 'EN MORA' || cuotasVencidas > 0) {
      return (
        <span 
          title={c.mora?.vencidaDesde ? ('Vencido desde ' + c.mora.vencidaDesde + ' - ' + c.mora.diasAtraso + ' días de atraso') : 'Cuota vencida'}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-rose-100/70 text-rose-700 border border-rose-300/60 shadow-xs"
        >
          <AlertTriangle className="w-3 h-3 text-rose-600" />
          <span>Vencido</span>
        </span>
      );
    }

    if (est === 'VENCE HOY') {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-100/70 text-amber-700 border border-amber-300/60 shadow-xs">
          <Clock className="w-3 h-3 text-amber-600" />
          <span>Vence Hoy</span>
        </span>
      );
    }

    if (est === 'POR VENCER') {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-100/70 text-amber-700 border border-amber-300/60 shadow-xs">
          <Clock className="w-3 h-3 text-amber-600" />
          <span>Por Vencer</span>
        </span>
      );
    }

    return (
      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-emerald-100/70 text-emerald-700 border border-emerald-300/60 shadow-xs">
        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
        <span>Al Día</span>
      </span>
    );
  };


  // Handler to open full client & contract record (ficha)
  const handleVerFicha = (c: ControlCobranza) => {
    // 1. Direct match by contract code or id in contratos array
    let found = contratos.find(ctr => 
      (c.codigo_contrato && ctr.codigo_contrato === c.codigo_contrato) ||
      (c.contrato_id && String(ctr.id) === String(c.contrato_id))
    );

    // 2. Secondary match by client DNI or lote manzana/numero_lote
    if (!found) {
      found = contratos.find(ctr => {
        const cli = ctr.cliente || (ctr as any).clientes;
        const lt = ctr.lote || (ctr as any).lotes;
        if (c.dni && cli?.dni && String(cli.dni).trim() === String(c.dni).trim()) return true;
        if (
          c.manzana && c.numero_lote && lt &&
          String(lt.manzana).toUpperCase().trim() === String(c.manzana).toUpperCase().trim() &&
          String(lt.numero_lote).trim() === String(c.numero_lote).trim()
        ) {
          return true;
        }
        return false;
      });
    }

    if (found) {
      setSelectedContractDetail(found);
      return;
    }

    // 3. Fallback: synthesize a complete Contrato object matching Contrato schema
    const matchedCliente = clientes.find(cl => 
      (c.dni && String(cl.dni).trim() === String(c.dni).trim()) ||
      (cl.nombres_apellidos && c.propietario && cl.nombres_apellidos.trim().toLowerCase() === c.propietario.trim().toLowerCase())
    ) || {
      id: 0,
      dni: c.dni || '',
      nombres_apellidos: c.propietario || 'Cliente',
      telefono: c.telefono || '',
      direccion: '',
      correo: '',
      distrito: '',
      provincia: '',
      departamento: ''
    };

    const matchedLote = lotes.find(l => 
      String(l.manzana).toUpperCase().trim() === String(c.manzana || '').toUpperCase().trim() &&
      String(l.numero_lote).trim() === String(c.numero_lote || '').trim() &&
      (!c.etapa || Number(l.etapa) === Number(c.etapa))
    ) || {
      id: 0,
      etapa: Number(c.etapa) || 1,
      manzana: c.manzana || 'A',
      numero_lote: String(c.numero_lote || '1'),
      area_m2: 120,
      precio_lista: Number(c.precio_venta) || 0,
      estado: 'VENDIDO' as const
    };

    const estadoContrato: 'ACTIVO' | 'LIQUIDADO' | 'DESISTIDO' = 
      c.estado === 'LIQUIDADO' || c.saldo_restante === 0 
        ? 'LIQUIDADO' 
        : (c.estado === 'DESISTIDO' ? 'DESISTIDO' : 'ACTIVO');

    const syntheticContrato: Contrato = {
      id: Number(c.contrato_id) || 0,
      codigo_contrato: c.codigo_contrato,
      cliente_id: matchedCliente.id,
      lote_id: matchedLote.id,
      fecha_primer_pago: c.fecha_primer_pago || c.proximo_vencimiento || new Date().toISOString().split('T')[0],
      forma_compra: Number(c.total_cuotas) > 0 ? 'CREDITO' : 'CONTADO',
      precio_venta: Number(c.precio_venta) || 0,
      monto_inicial: Number(c.monto_inicial) || 0,
      saldo_financiar: Number(c.saldo_financiar) || (Number(c.precio_venta) - Number(c.monto_inicial)),
      cantidad_cuotas: Number(c.total_cuotas) || 0,
      monto_cuota: Number(c.monto_cuota) || 0,
      estado: estadoContrato,
      cliente: matchedCliente as any,
      lote: matchedLote as any
    };

    setSelectedContractDetail(syntheticContrato);
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-extrabold text-slate-900 tracking-tight">
              Control de Cobranzas
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100/70 text-emerald-800 border border-emerald-300/60 shadow-xs">
              {filteredCobranzas.length} contratos
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => setIsNuevoClienteModalOpen(true)}
            className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white rounded-xl text-xs font-semibold shadow-md shadow-emerald-600/25 transition-all duration-200 flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>+ Nuevo Cliente</span>
          </button>
          <button
            onClick={() => {
              setReporteInitialCuotas(0);
              setIsReporteModalOpen(true);
            }}
            className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-300 text-emerald-800 rounded-xl text-xs font-bold transition-all duration-200 flex items-center gap-2 shadow-xs hover:shadow-sm active:scale-[0.98] cursor-pointer"
            title="Generar reporte en Excel: clientes al día, en mora, cuotas pagadas y saldo restante del terreno"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Reporte Cartera &amp; Cobranzas (.xlsx)</span>
          </button>
          <button
            onClick={handleExportCSV}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition-all duration-200 flex items-center gap-2 shadow-xs hover:shadow-sm active:scale-[0.98] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* Mora KPI cards - Defined contour & deep soft shadow like reference */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Contratos en Mora */}
        <div
          onClick={() => { 
            setSelectedCuotasVencidas('1');
            setSelectedEstado('ALL');
            setSortBy('MORA_CUOTAS'); 
            setCurrentPage(1); 
          }}
          className={`text-left rounded-2xl p-5 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 transition-all duration-300 cursor-pointer group flex items-center gap-4 bg-white border ${
            selectedCuotasVencidas === '1' && selectedEstado === 'ALL'
              ? 'border-rose-400 ring-2 ring-rose-400/20 bg-rose-50/30'
              : 'border-slate-200 hover:border-rose-300'
          }`}
        >
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center shrink-0 border border-rose-200/70 shadow-2xs">
            <Users className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Contratos en Mora
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {moraStats.contratos}
            </p>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="group-hover:text-rose-600 font-semibold transition-colors">Filtrar tabla</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReporteInitialCuotas(1);
                  setIsReporteModalOpen(true);
                }}
                className="text-emerald-700 hover:text-emerald-800 font-bold underline text-[10px] cursor-pointer"
              >
                Excel 1+
              </button>
            </div>
          </div>
        </div>

        {/* Cuotas Vencidas */}
        <div 
          onClick={() => {
            setSelectedCuotasVencidas('1');
            setSelectedEstado('ALL');
            setSortBy('MORA_CUOTAS');
            setCurrentPage(1);
          }}
          className="text-left bg-white border border-slate-200 hover:border-amber-300 rounded-2xl p-5 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 transition-all duration-300 cursor-pointer group flex items-center gap-4"
        >
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0 border border-amber-200/70 shadow-2xs">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Cuotas Vencidas
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {moraStats.cuotas}
            </p>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="group-hover:text-amber-600 font-semibold transition-colors">Filtrar tabla</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReporteInitialCuotas(3);
                  setIsReporteModalOpen(true);
                }}
                className="text-emerald-700 hover:text-emerald-800 font-bold underline text-[10px] cursor-pointer"
              >
                Excel 3+
              </button>
            </div>
          </div>
        </div>

        {/* Monto Vencido */}
        <div className="bg-white border border-slate-200 hover:border-rose-300 rounded-2xl p-5 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 transition-all duration-300 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0 border border-rose-200/70 shadow-2xs">
            <Wallet className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Monto Vencido
            </span>
            <p className="text-2xl xl:text-3xl font-extrabold text-rose-600 tracking-tight my-0.5">
              S/ {moraStats.monto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </p>
            <p className="text-[11px] text-slate-400 font-medium">Deuda exigible por cobrar</p>
          </div>
        </div>

        {/* Mora Grave */}
        <div
          onClick={() => { 
            setSelectedCuotasVencidas('4'); 
            setSelectedEstado('ALL');
            setSortBy('MORA_DIAS'); 
            setCurrentPage(1); 
          }}
          className={`text-left rounded-2xl p-5 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 transition-all duration-300 cursor-pointer group flex items-center gap-4 bg-white border ${
            selectedCuotasVencidas === '4'
              ? 'border-purple-400 ring-2 ring-purple-400/20 bg-purple-50/30'
              : 'border-slate-200 hover:border-purple-300'
          }`}
        >
          <div className="w-14 h-14 rounded-2xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0 border border-purple-200/70 shadow-2xs">
            <Hourglass className="w-7 h-7" />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Mora Grave (4+)
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {moraStats.graves}
            </p>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span className="group-hover:text-purple-600 font-semibold transition-colors">Filtrar tabla</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReporteInitialCuotas(4);
                  setIsReporteModalOpen(true);
                }}
                className="text-purple-700 hover:text-purple-800 font-bold underline text-[10px] cursor-pointer"
              >
                Excel 4+
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar - Image 3: Visible contour & soft drop shadow */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)]">
        {/* Fila 1: Buscador general + Cuotas Vencidas + Estado + Ordenar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Buscador General en tiempo real */}
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Buscar por DNI, Propietario o Contrato..."
              className="w-full pl-9 pr-8 py-2.5 bg-slate-50/70 hover:bg-white focus:bg-white border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                title="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Cuotas Vencidas Filter */}
          <div>
            <select
              value={selectedCuotasVencidas}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCuotasVencidas(val);
                if (val !== 'ALL' && val !== '0' && (selectedEstado === 'AL DIA' || selectedEstado === 'LIQUIDADO')) {
                  setSelectedEstado('ALL');
                } else if (val === '0' && selectedEstado === 'EN MORA') {
                  setSelectedEstado('ALL');
                }
                setCurrentPage(1);
              }}
              className={`w-full px-3.5 py-2.5 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer font-medium shadow-2xs transition-all ${
                selectedCuotasVencidas !== 'ALL'
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-semibold ring-1 ring-emerald-400/30'
                  : 'bg-slate-50/70 hover:bg-white border-slate-200 text-slate-700'
              }`}
            >
              <option value="ALL">Cuotas: Todas</option>
              <option value="1">1+ cuota vencida (Mora)</option>
              <option value="2">2+ cuotas vencidas</option>
              <option value="3">3+ cuotas vencidas</option>
              <option value="4">4+ cuotas (Grave)</option>
              <option value="6">6+ cuotas (Crítica)</option>
              <option value="0">Al Día (0 cuotas)</option>
            </select>
          </div>

          {/* Estado Filter: AL DIA, POR VENCER, EN MORA, LIQUIDADO, DESISTIDO */}
          <div>
            <select
              value={selectedEstado}
              onChange={(e) => {
                setSelectedEstado(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3.5 py-2.5 bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl text-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer shadow-2xs transition-all"
            >
              <option value="ALL">Todos los Estados</option>
              <option value="AL DIA">Al Día</option>
              <option value="POR VENCER">Por Vencer</option>
              <option value="EN MORA">Vencidos / En Mora</option>
              <option value="LIQUIDADO">Liquidado</option>
              <option value="DESISTIDO">Desistidos ({moraStats.desistidos})</option>
            </select>
          </div>

          {/* Sort */}
          <div>
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3.5 py-2.5 bg-slate-50/70 hover:bg-white border border-slate-200 rounded-xl text-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer shadow-2xs transition-all"
            >
              <option value="CONTRATO">Ordenar: Código</option>
              <option value="MORA_CUOTAS">Más cuotas vencidas</option>
              <option value="MORA_MONTO">Mayor monto vencido</option>
              <option value="MORA_DIAS">Más días atraso</option>
            </select>
          </div>
        </div>

        {/* Fila 2: Buscadores Independientes (Asesor, Manzana, Mes, Año, Metraje) */}
        <div className="pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5 mb-2.5">
            <Filter className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              Buscadores Específicos
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {/* 1. Buscador Asesor */}
            <div className="relative">
              <UserCheck className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchAsesor}
                onChange={(e) => {
                  setSearchAsesor(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Buscar Asesor..."
                className={`w-full pl-9 pr-7 py-2 bg-slate-50/70 hover:bg-white focus:bg-white border rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all ${
                  searchAsesor ? 'border-emerald-400 bg-emerald-50/40 font-semibold' : 'border-slate-200'
                }`}
              />
              {searchAsesor && (
                <button
                  type="button"
                  onClick={() => { setSearchAsesor(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar asesor"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 2. Buscador Manzana (independiente, sin select) */}
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchManzana}
                onChange={(e) => {
                  setSearchManzana(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Buscar Manzana (ej. A, B, R1)..."
                className={`w-full pl-9 pr-7 py-2 bg-slate-50/70 hover:bg-white focus:bg-white border rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all ${
                  searchManzana ? 'border-emerald-400 bg-emerald-50/40 font-semibold' : 'border-slate-200'
                }`}
              />
              {searchManzana && (
                <button
                  type="button"
                  onClick={() => { setSearchManzana(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar manzana"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 3. Buscador Periodo o mes de contrato */}
            <div className="relative">
              <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchMes}
                onChange={(e) => {
                  setSearchMes(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Mes (ej. Octubre, Noviembre)..."
                className={`w-full pl-9 pr-7 py-2 bg-slate-50/70 hover:bg-white focus:bg-white border rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all ${
                  searchMes ? 'border-emerald-400 bg-emerald-50/40 font-semibold' : 'border-slate-200'
                }`}
              />
              {searchMes && (
                <button
                  type="button"
                  onClick={() => { setSearchMes(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar mes"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 4. Buscador Año */}
            <div className="relative">
              <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchAnio}
                onChange={(e) => {
                  setSearchAnio(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Año (ej. 2024, 2025, 2026)..."
                className={`w-full pl-9 pr-7 py-2 bg-slate-50/70 hover:bg-white focus:bg-white border rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all ${
                  searchAnio ? 'border-emerald-400 bg-emerald-50/40 font-semibold' : 'border-slate-200'
                }`}
              />
              {searchAnio && (
                <button
                  type="button"
                  onClick={() => { setSearchAnio(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar año"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* 5. Buscador Metraje */}
            <div className="relative">
              <Layers className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchMetraje}
                onChange={(e) => {
                  setSearchMetraje(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Metraje m² (ej. 120, 90)..."
                className={`w-full pl-9 pr-7 py-2 bg-slate-50/70 hover:bg-white focus:bg-white border rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs transition-all ${
                  searchMetraje ? 'border-emerald-400 bg-emerald-50/40 font-semibold' : 'border-slate-200'
                }`}
              />
              {searchMetraje && (
                <button
                  type="button"
                  onClick={() => { setSearchMetraje(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  title="Limpiar metraje"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Active filters pill bar */}
      {(searchTerm || searchAsesor || searchManzana || searchMes || searchAnio || searchMetraje || selectedEstado !== 'ALL' || selectedCuotasVencidas !== 'ALL') && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-600">Filtros activos:</span>

            {searchAsesor && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Asesor: "{searchAsesor}"</span>
                <button
                  type="button"
                  onClick={() => { setSearchAsesor(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                  title="Quitar filtro asesor"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {searchManzana && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Mz: "{searchManzana}"</span>
                <button
                  type="button"
                  onClick={() => { setSearchManzana(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                  title="Quitar filtro manzana"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {searchMes && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Mes: "{searchMes}"</span>
                <button
                  type="button"
                  onClick={() => { setSearchMes(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                  title="Quitar filtro mes"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {searchAnio && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Año: "{searchAnio}"</span>
                <button
                  type="button"
                  onClick={() => { setSearchAnio(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                  title="Quitar filtro año"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {searchMetraje && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Metraje: "{searchMetraje} m²"</span>
                <button
                  type="button"
                  onClick={() => { setSearchMetraje(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                  title="Quitar filtro metraje"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedCuotasVencidas !== 'ALL' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
                <span>Cuotas: {selectedCuotasVencidas === '0' ? 'Al día (0)' : `${selectedCuotasVencidas}+ vencidas`}</span>
                <button
                  type="button"
                  onClick={() => { setSelectedCuotasVencidas('ALL'); setCurrentPage(1); }}
                  className="hover:text-emerald-950 cursor-pointer p-0.5"
                  title="Quitar filtro de cuotas vencidas"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {selectedEstado !== 'ALL' && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Estado: {selectedEstado}</span>
                <button
                  type="button"
                  onClick={() => { setSelectedEstado('ALL'); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}

            {searchTerm && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-800 border border-slate-200 shadow-2xs">
                <span>Búsqueda: "{searchTerm}"</span>
                <button
                  type="button"
                  onClick={() => { setSearchTerm(''); setCurrentPage(1); }}
                  className="hover:text-slate-950 cursor-pointer p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setSearchTerm('');
              setSearchAsesor('');
              setSearchManzana('');
              setSearchMes('');
              setSearchAnio('');
              setSearchMetraje('');
              setSelectedEstado('ALL');
              setSelectedCuotasVencidas('ALL');
              setCurrentPage(1);
            }}
            className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 underline flex items-center gap-1 cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3 h-3 text-slate-500" />
            <span>Restablecer filtros ({filteredCobranzas.length} contratos)</span>
          </button>
        </div>
      )}

      {/* Cobranzas Table - Image 4: Rounded 3xl, defined border & rich soft shadow */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-[0_12px_30px_-4px_rgba(15,23,42,0.08),0_4px_10px_-2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4 bg-white border-b border-slate-100 text-xs">
          <div className="flex items-center gap-2 text-slate-700 font-semibold">
            <span>Mostrando <b className="text-slate-900">{filteredCobranzas.length}</b> clientes en cobranzas</span>
            {moraStats.desistidos > 0 && (
              <span className="text-slate-400 font-medium">• {moraStats.desistidos} clientes desistidos</span>
            )}
          </div>
          <label 
            title="Mostrar u ocultar clientes desistidos de la lista de cobranzas"
            className="flex items-center gap-2 text-slate-700 hover:text-slate-900 cursor-pointer select-none text-xs font-semibold px-3 py-1.5 rounded-xl hover:bg-slate-50 transition-colors border border-transparent hover:border-slate-200"
          >
            <input
              type="checkbox"
              checked={mostrarDesistidos}
              onChange={(e) => { setMostrarDesistidos(e.target.checked); setCurrentPage(1); }}
              className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500 cursor-pointer"
            />
            <UserX className={`w-4 h-4 ${mostrarDesistidos ? 'text-slate-700' : 'text-slate-400'}`} />
            <span>Mostrar desistidos</span>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/70 text-slate-400 uppercase text-[11px] font-bold border-b border-slate-100 tracking-wider">
              <tr>
                <th className="px-4 py-3">Contrato &amp; Lote</th>
                <th className="px-4 py-3">Propietario / Contacto</th>
                <th className="px-4 py-3 w-40">Avance de Cuotas</th>
                <th className="px-4 py-3">Deuda Vencida</th>
                <th className="px-4 py-3">Último Pago Realizado</th>
                <th className="px-4 py-3">Próximo Vencimiento</th>
                <th className="px-4 py-3 text-right">Cuota</th>
                <th className="px-4 py-3 text-right">Saldo Restante</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="animate-pulse">
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-28"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-40"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-32"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-24"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-32"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-36"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-16 ml-auto"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-20 ml-auto"></div></td>
                    <td className="px-4 py-3.5"><div className="h-4 bg-slate-100 rounded w-16 mx-auto"></div></td>
                    <td className="px-4 py-3.5"><div className="h-6 bg-slate-100 rounded w-20 mx-auto"></div></td>
                  </tr>
                ))
              ) : paginatedCobranzas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                    <AlertTriangle className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                    <p className="text-xs font-medium text-slate-700">No se encontraron contratos con los filtros aplicados</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Pruebe ajustando el término de búsqueda o seleccione otra opción</p>
                  </td>
                </tr>
              ) : (
                paginatedCobranzas.map((c) => {
                  const percent = Math.min(100, Math.round(((c.cuotas_pagadas || 0) / (c.total_cuotas || 1)) * 100));
                  const isLiquidado = c.estado_cobranza === 'LIQUIDADO' || c.saldo_restante === 0;

                  return (
                    <tr key={c.codigo_contrato} className="hover:bg-slate-50/80 transition-colors">
                      {/* Contrato & Lote */}
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleVerFicha(c)}
                          className="font-semibold text-slate-900 font-mono text-xs hover:text-emerald-600 transition-colors cursor-pointer text-left flex items-center gap-1 group"
                          title="Clic para ver ficha completa"
                        >
                          <span>{c.codigo_contrato}</span>
                          <Eye className="w-3 h-3 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </button>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                          <Building2 className="w-3 h-3 text-slate-400" />
                          <span>Mz {c.manzana} • Lt {c.numero_lote}{c.area_m2 ? ` • ${c.area_m2} m²` : ''}</span>
                        </div>
                      </td>

                      {/* Propietario / WhatsApp */}
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => handleVerFicha(c)}
                          className="font-medium text-slate-800 text-xs truncate max-w-xs hover:text-emerald-600 transition-colors cursor-pointer text-left block"
                          title="Clic para ver ficha del cliente"
                        >
                          {c.propietario}
                        </button>
                        <div className="flex items-center gap-2.5 mt-0.5 text-[11px] text-slate-500">
                          <span>DNI {c.dni}</span>
                          {c.telefono && (
                            <a
                              href={getWhatsAppUrl(c)}
                              target="_blank"
                              rel="noreferrer"
                              title="Enviar recordatorio de pago por WhatsApp"
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors font-medium text-[10px]"
                            >
                              <MessageCircle className="w-2.5 h-2.5 text-emerald-600" />
                              <span>{c.telefono}</span>
                            </a>
                          )}
                        </div>
                        {(c.asesor || c.mes_contrato) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                            {c.asesor && (
                              <span className="text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded font-medium">
                                Asesor: {c.asesor}
                              </span>
                            )}
                            {c.mes_contrato && (
                              <span className="text-slate-500 bg-slate-50 px-1.5 py-0.2 rounded border border-slate-200">
                                {c.mes_contrato}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Visual Progress Bar */}
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-between text-[11px] font-medium mb-1">
                          <span className="text-slate-600">
                            {c.cuotas_pagadas} de {c.total_cuotas} cuotas
                          </span>
                          <span className="text-slate-800 font-semibold">{percent}%</span>
                        </div>
                        <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isLiquidado 
                                ? 'bg-blue-500' 
                                : c.estado_cobranza === 'EN MORA'
                                  ? 'bg-rose-500'
                                  : 'bg-emerald-500'
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 block mt-0.5">
                          {c.cuotas_pendientes} cuotas restantes
                        </span>
                      </td>

                      {/* Deuda Vencida (Mora) */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {renderMoraCell(c)}
                      </td>

                      {/* Último Pago Realizado */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {(() => {
                          const pagoInfo = getUltimoPagoInfo(c);

                          if (isLiquidado && pagoInfo.hasPaidCuotas) {
                            return (
                              <div>
                                <div className="font-semibold text-blue-700 text-xs flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                  <span>{pagoInfo.textoCuota}</span>
                                </div>
                                <span className="text-[11px] text-blue-600/80 block mt-0.5">
                                  {pagoInfo.mesNombre ? `Mes de ${pagoInfo.mesNombre}` : 'Total liquidado'}
                                </span>
                              </div>
                            );
                          }

                          if (!pagoInfo.hasPaidCuotas) {
                            return (
                              <div>
                                <div className="font-medium text-amber-700 text-xs flex items-center gap-1.5">
                                  <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  <span>{pagoInfo.textoCuota}</span>
                                </div>
                                <span className="text-[11px] text-slate-500 block mt-0.5">
                                  {pagoInfo.mesOFecha}
                                </span>
                              </div>
                            );
                          }

                          return (
                            <div>
                              <div className="font-medium text-slate-800 text-xs flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span className="font-bold text-emerald-800">{pagoInfo.textoCuota}</span>
                                {pagoInfo.mesNombre && (
                                  <span className="text-slate-600 font-semibold">• {pagoInfo.mesNombre}</span>
                                )}
                              </div>
                              <span className="text-[11px] text-slate-500 block mt-0.5">
                                {pagoInfo.fechaReal ? (
                                  <>Abono el {formatDueDate(pagoInfo.fechaReal)}</>
                                ) : (
                                  <>{pagoInfo.mesOFecha}</>
                                )}
                              </span>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Próxima Cuota & Vencimiento */}
                      <td className="px-4 py-3 whitespace-nowrap">
                        {isLiquidado ? (
                          <span className="text-slate-400 text-[11px]">Total amortizado</span>
                        ) : (
                          <div>
                            <div className="font-medium text-slate-800 text-xs flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>Cuota #{c.proximo_numero_cuota || (c.cuotas_pagadas + 1)}</span>
                            </div>
                            <span className="text-[11px] text-slate-500 block mt-0.5">
                              {formatDueDate(c.proximo_vencimiento)}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* Cuota Mensual */}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {Number(c.cuotas_pendientes) === 1 && Number(c.saldo_restante) > 0 && Number(c.saldo_restante) !== Number(c.monto_cuota) ? (
                          <>
                            <span className="font-bold text-emerald-800 text-xs block">
                              S/ {Number(c.saldo_restante).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                            </span>
                            <span className="inline-block text-[9px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                              Última cuota
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="font-medium text-slate-900 text-xs block">
                              S/ {Number(c.monto_cuota).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                            </span>
                            <span className="text-[10px] text-slate-400">Inicial: S/ {c.monto_inicial}</span>
                          </>
                        )}
                      </td>

                      {/* Saldo Restante */}
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span className={`font-semibold text-xs block ${isLiquidado ? 'text-blue-600' : 'text-slate-900'}`}>
                          S/ {Number(c.saldo_restante).toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[10px] text-slate-400">Total: S/ {c.precio_venta}</span>
                      </td>

                      {/* Estado Cobranza Badge */}
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {renderEstadoBadge(c)}
                      </td>

                      {/* Action Buttons: Ver Ficha, Registrar Pago & Desistir / Reactivar */}
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleVerFicha(c)}
                            title="Ver ficha completa del cliente y contrato"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-xs transition-colors cursor-pointer"
                          >
                            <Eye className="w-3 h-3 text-slate-500" />
                            <span>Ficha</span>
                          </button>

                          {(c.estado === 'DESISTIDO' || c.estado_cobranza === 'DESISTIDO') ? (
                            <button
                              type="button"
                              onClick={() => setContratoToReactivar(c)}
                              title="Reactivar contrato de este cliente"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-emerald-800 bg-slate-100 hover:bg-emerald-50 border border-slate-300 hover:border-emerald-300 rounded-lg shadow-xs transition-colors cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3 text-slate-600" />
                              <span>Reactivar</span>
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setSelectedContractForPayment(c)}
                                title="Registrar nuevo pago / cuota"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors cursor-pointer"
                              >
                                <CreditCard className="w-3 h-3" />
                                <span>Pagar</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setContratoToDesistir(c)}
                                title="Desistir cliente / contrato"
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-400 hover:text-rose-700 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg transition-colors cursor-pointer"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span className="hidden xl:inline text-[11px]">Desistir</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-6 py-4 bg-white border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2 font-medium">
            <span>Página <b className="text-slate-800">{currentPage}</b> de <b className="text-slate-800">{totalPages}</b></span>
            <span>•</span>
            <span>Total: <b className="text-slate-800">{filteredCobranzas.length}</b> contratos</span>
          </div>

          <div className="flex items-center gap-2.5">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 bg-slate-50 hover:bg-white border border-slate-200 rounded-xl text-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer shadow-2xs transition-all"
            >
              <option value={15}>15 por página</option>
              <option value={25}>25 por página</option>
              <option value={50}>50 por página</option>
            </select>

            <button
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="w-8 h-8 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              disabled={currentPage >= totalPages}
              className="w-8 h-8 flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shadow-2xs active:scale-95 transition-all cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Reporte de Cuotas Vencidas en Excel Modal */}
      <ReporteCuotasVencidasModal
        isOpen={isReporteModalOpen}
        onClose={() => setIsReporteModalOpen(false)}
        initialMinCuotas={reporteInitialCuotas}
      />

      {/* Desistir Cliente Modal */}
      <DesistirClienteModal
        isOpen={!!contratoToDesistir}
        onClose={() => setContratoToDesistir(null)}
        target={contratoToDesistir}
      />

      {/* Reactivar Cliente Modal */}
      <ReactivarClienteModal
        isOpen={!!contratoToReactivar}
        onClose={() => setContratoToReactivar(null)}
        target={contratoToReactivar}
      />
    </div>
  );
};
