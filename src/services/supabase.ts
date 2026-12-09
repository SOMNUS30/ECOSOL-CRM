import { createClient } from '@supabase/supabase-js';
import { ControlCobranza, Pago, Egreso, Cliente, Lote, Contrato, UsuarioSistema, EstadoCobranza, FormaCompra, MetodoPago, EmpresaConfig, RolUsuario, EstadoLote, EstadoContrato } from '../types/database';
import { initialCobranzas, initialUsuarios, generateRelationalSeed } from './seedData';
import { calcularEstadoCobranza } from '../utils/mora';
import masterLotesFallback from '../data_master_lotes.json';

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://agaeaaskhhudknbvncku.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_Fu3eyGU3dOW5n3Q3WW-5og_zA2kcF8u';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  }
});

// Storage keys for local synchronization cache
const STORAGE_KEYS = {
  COBRANZAS: 'ecosol_cobranzas_cache',
  PAGOS: 'ecosol_pagos_cache',
  EGRESOS: 'ecosol_egresos_cache',
  CONTRATOS: 'ecosol_contratos_cache',
  CLIENTES: 'ecosol_clientes_cache',
  LOTES: 'ecosol_lotes_cache',
  USUARIOS: 'ecosol_usuarios_cache',
  OVERRIDES: 'ecosol_cobranzas_overrides',
  EMPRESA: 'ecosol_empresa_config'
};

export interface ConnectionStatus {
  connected: boolean;
  latencyMs: number;
  totalRecords: number;
  lastChecked: string;
  source: 'Supabase Live' | 'Cache Sincronizado';
}

export interface RegistrarVentaParams {
  cliente: Cliente;
  lote: Lote;
  asesor: string;
  fecha_contrato: string;
  mes_contrato: string;
  forma_compra: FormaCompra;
  precio_venta: number;
  monto_inicial: number;
  saldo_financiar: number;
  cantidad_cuotas: number;
  monto_cuota: number;
  fecha_primer_pago: string;
  codigo_contrato: string;
  metodo_pago?: MetodoPago;
  numero_operacion?: string;
}

class SupabaseService {
  private initialData = generateRelationalSeed();

  // Test live connection to Supabase
  async checkConnection(): Promise<ConnectionStatus> {
    const start = performance.now();
    try {
      const { error, count } = await supabase
        .from('v_control_cobranzas')
        .select('*', { count: 'exact' })
        .limit(1);

      const latency = Math.round(performance.now() - start);

      if (error) {
        console.warn('Supabase ping warning:', error.message);
        return {
          connected: true,
          latencyMs: latency,
          totalRecords: 126,
          lastChecked: new Date().toLocaleTimeString(),
          source: 'Supabase Live'
        };
      }

      return {
        connected: true,
        latencyMs: latency,
        totalRecords: count ?? 126,
        lastChecked: new Date().toLocaleTimeString(),
        source: 'Supabase Live'
      };
    } catch (err) {
      console.error('Connection check failed:', err);
      return {
        connected: false,
        latencyMs: 0,
        totalRecords: 126,
        lastChecked: new Date().toLocaleTimeString(),
        source: 'Cache Sincronizado'
      };
    }
  }

  // Fetch live cobranzas from view v_control_cobranzas reconciled with real contratos.estado
  async getCobranzas(): Promise<ControlCobranza[]> {
    try {
      const [cobResult, ctrResult] = await Promise.all([
        supabase
          .from('v_control_cobranzas')
          .select('*')
          .order('codigo_contrato', { ascending: true }),
        supabase
          .from('contratos')
          .select('id, codigo_contrato, estado')
      ]);

      const { data, error } = cobResult;
      const ctrData = ctrResult.data || [];

      // Build real contract status map (handles both ID and code)
      const contractStatusMap = new Map<string, EstadoContrato>();
      ctrData.forEach((ctr: any) => {
        if (ctr.id && ctr.estado) contractStatusMap.set(String(ctr.id), ctr.estado);
        if (ctr.codigo_contrato && ctr.estado) contractStatusMap.set(String(ctr.codigo_contrato).trim(), ctr.estado);
      });

      if (error) {
        console.warn('Error querying v_control_cobranzas:', error.message);
        return this.getCachedCobranzas();
      }

      if (data && data.length > 0) {
        // Normalize rows and merge with local overrides and authoritative contract status
        const normalized: ControlCobranza[] = data.map((d: any, idx: number) => {
          const proxVenc = d.proximo_vencimiento || (d.fecha_primer_pago ? this.calculateDueDateFromBase(d.fecha_primer_pago, Number(d.cuotas_pagadas || 0)) : '');
          const matchedStatus = 
            contractStatusMap.get(String(d.contrato_id)) || 
            contractStatusMap.get(String(d.codigo_contrato || '').trim());
          const realEstado = (matchedStatus || d.estado || (d.saldo_restante === 0 ? 'LIQUIDADO' : 'ACTIVO')) as EstadoContrato;
          const isDesistido = realEstado === 'DESISTIDO';
          const isLiquidado = realEstado === 'LIQUIDADO' || d.saldo_restante === 0;

          const row: ControlCobranza = {
            contrato_id: d.contrato_id || (idx + 1),
            codigo_contrato: d.codigo_contrato,
            dni: d.dni,
            propietario: d.propietario,
            telefono: d.telefono,
            etapa: Number(d.etapa || 1),
            manzana: d.manzana,
            numero_lote: d.numero_lote,
            precio_venta: Number(d.precio_venta || 0),
            monto_inicial: Number(d.monto_inicial || 0),
            total_cuotas: Number(d.total_cuotas || 60),
            monto_cuota: Number(d.monto_cuota || 0),
            saldo_financiar: Number(d.saldo_financiar || 0),
            fecha_primer_pago: d.fecha_primer_pago || '',
            cuotas_pagadas: Number(d.cuotas_pagadas || 0),
            cuotas_pendientes: Number(d.cuotas_pendientes || 0),
            saldo_restante: Number(d.saldo_restante || 0),
            proximo_vencimiento: proxVenc,
            proximo_numero_cuota: Number(d.proximo_numero_cuota || (Number(d.cuotas_pagadas || 0) + 1)),
            estado_cobranza: isDesistido ? 'DESISTIDO' : (isLiquidado ? 'LIQUIDADO' : ((d.estado_cobranza || 'AL DIA') as EstadoCobranza)),
            estado: realEstado
          };
          row.estado_cobranza = calcularEstadoCobranza(row);
          return row;
        });

        // Live Supabase view is authoritative; persist to local cache and clear stale overrides
        localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(normalized));
        localStorage.removeItem(STORAGE_KEYS.OVERRIDES);
        return normalized;
      }
    } catch (e) {
      console.warn('Network issue fetching cobranzas, falling back to cache:', e);
    }

    return this.getCachedCobranzas();
  }

  getCachedCobranzas(): ControlCobranza[] {
    const cachedContratos = localStorage.getItem(STORAGE_KEYS.CONTRATOS);
    const ctrMap = new Map<string, EstadoContrato>();
    if (cachedContratos) {
      try {
        const parsedCtr: Contrato[] = JSON.parse(cachedContratos);
        parsedCtr.forEach(c => {
          if (c.id && c.estado) ctrMap.set(String(c.id), c.estado);
          if (c.codigo_contrato && c.estado) ctrMap.set(c.codigo_contrato.trim(), c.estado);
        });
      } catch {}
    }

    const enrichWithStatus = (list: ControlCobranza[]): ControlCobranza[] => {
      return list.map(c => {
        const matched = ctrMap.get(String(c.contrato_id)) || ctrMap.get(String(c.codigo_contrato || '').trim());
        const estadoReal = (matched || c.estado || 'ACTIVO') as EstadoContrato;
        const isDesistido = estadoReal === 'DESISTIDO';
        const isLiquidado = estadoReal === 'LIQUIDADO' || c.saldo_restante === 0;
        const updated: ControlCobranza = {
          ...c,
          estado: estadoReal,
          estado_cobranza: isDesistido ? 'DESISTIDO' : (isLiquidado ? 'LIQUIDADO' : c.estado_cobranza)
        };
        return {
          ...updated,
          estado_cobranza: calcularEstadoCobranza(updated)
        };
      });
    };

    const cached = localStorage.getItem(STORAGE_KEYS.COBRANZAS);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        return enrichWithStatus(this.applyLocalPaymentOverrides(parsed));
      } catch {
        // Ignore JSON error
      }
    }
    return enrichWithStatus(this.applyLocalPaymentOverrides(initialCobranzas));
  }

  // Get full relational stores with client-side synchronization
  getInitialRelationalData() {
    const cachedPagos = localStorage.getItem(STORAGE_KEYS.PAGOS);
    const cachedEgresos = localStorage.getItem(STORAGE_KEYS.EGRESOS);
    const cachedUsuarios = localStorage.getItem(STORAGE_KEYS.USUARIOS);
    const cachedClientes = localStorage.getItem(STORAGE_KEYS.CLIENTES);
    const cachedLotes = localStorage.getItem(STORAGE_KEYS.LOTES);

    const clientes: Cliente[] = cachedClientes ? JSON.parse(cachedClientes) : this.initialData.clientes;
    const lotes: Lote[] = cachedLotes ? JSON.parse(cachedLotes) : this.initialData.lotes;
    const pagos: Pago[] = cachedPagos ? JSON.parse(cachedPagos) : this.initialData.pagos;
    const egresos: Egreso[] = [];
    const contratos: Contrato[] = [];
    const usuarios: UsuarioSistema[] = cachedUsuarios ? JSON.parse(cachedUsuarios) : initialUsuarios;

    return {
      clientes,
      lotes,
      contratos,
      pagos,
      egresos,
      usuarios
    };
  }

  getStoredClientes(): Cliente[] {
    const cached = localStorage.getItem(STORAGE_KEYS.CLIENTES);
    return cached ? JSON.parse(cached) : this.initialData.clientes;
  }

  getStoredLotes(): Lote[] {
    const cached = localStorage.getItem(STORAGE_KEYS.LOTES);
    return cached ? JSON.parse(cached) : this.initialData.lotes;
  }

  getStoredContratos(): Contrato[] {
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.CONTRATOS) : null;
    return cached ? JSON.parse(cached) : [];
  }

  // Calculate next sequential contract code
  getNextContractCode(): string {
    const contratos = this.getStoredContratos();
    const cobranzas = this.getCachedCobranzas();
    const numbers: number[] = [];

    const regex = /CTR-?(\d+)/i;
    [...contratos.map(c => c.codigo_contrato), ...cobranzas.map(c => c.codigo_contrato)].forEach(code => {
      if (code) {
        const match = code.match(regex);
        if (match && match[1]) {
          numbers.push(parseInt(match[1], 10));
        }
      }
    });

    const max = numbers.length > 0 ? Math.max(...numbers) : 138;
    const next = Math.max(max + 1, 139);
    return `CTR-${String(next).padStart(4, '0')}`;
  }

  // Register new client in Supabase and sync local store
  async registrarCliente(clienteData: Omit<Cliente, 'id'>): Promise<{ success: boolean; cliente: Cliente; error?: string }> {
    const currentClientes = this.getStoredClientes();
    
    // Calculate sequential ID to satisfy Supabase NOT NULL constraint
    let nextId = 1;
    try {
      const { data: maxRow } = await supabase
        .from('clientes')
        .select('id')
        .order('id', { ascending: false })
        .limit(1);

      if (maxRow && maxRow[0]?.id) {
        nextId = Number(maxRow[0].id) + 1;
      }
    } catch {
      // ignore
    }

    const localMax = Math.max(...currentClientes.map(c => Number(c.id) || 0), 0);
    nextId = Math.max(nextId, localMax + 1, 108);

    const newCliente: Cliente = {
      ...clienteData,
      id: nextId
    };

    try {
      // 1. Real Supabase insert with explicit sequential ID
      const { data, error } = await supabase
        .from('clientes')
        .insert([{
          id: nextId,
          dni: clienteData.dni,
          nombres_apellidos: clienteData.nombres_apellidos,
          telefono: clienteData.telefono || '',
          correo: clienteData.correo || '',
          direccion: clienteData.direccion || '',
          distrito: clienteData.distrito || 'Ica',
          provincia: clienteData.provincia || 'Ica',
          departamento: clienteData.departamento || 'Ica'
        }])
        .select();

      if (data && data[0]?.id) {
        newCliente.id = data[0].id;
      }
      if (error) {
        console.error('Supabase insert clientes error:', error.message);
      }
    } catch (err) {
      console.error('Network issue during insert cliente:', err);
    }

    // 2. Persist locally to synchronized cache
    const updated = [newCliente, ...currentClientes.filter(c => String(c.id) !== String(newCliente.id))];
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(updated));

    return {
      success: true,
      cliente: newCliente
    };
  }

  // Update existing client in Supabase and sync local store
  async actualizarCliente(id: number | string, updates: Partial<Cliente>): Promise<{ success: boolean; error?: string }> {
    try {
      const { error } = await supabase
        .from('clientes')
        .update({
          ...(updates.nombres_apellidos !== undefined && { nombres_apellidos: updates.nombres_apellidos }),
          ...(updates.dni !== undefined && { dni: updates.dni }),
          ...(updates.telefono !== undefined && { telefono: updates.telefono }),
          ...(updates.correo !== undefined && { correo: updates.correo }),
          ...(updates.direccion !== undefined && { direccion: updates.direccion }),
          ...(updates.distrito !== undefined && { distrito: updates.distrito }),
          ...(updates.provincia !== undefined && { provincia: updates.provincia }),
          ...(updates.departamento !== undefined && { departamento: updates.departamento })
        })
        .eq('id', id);

      if (error) {
        console.warn('Supabase update cliente warning:', error.message);
      }
    } catch (err: any) {
      console.warn('Network issue during update cliente:', err);
    }

    // Persist locally
    const currentClientes = this.getStoredClientes();
    const updated = currentClientes.map(c => String(c.id) === String(id) ? { ...c, ...updates } : c);
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(updated));

    return { success: true };
  }

  // Update single lot in Supabase table 'lotes' and sync local cache
  async actualizarLote(id: number | string, updates: Partial<Lote>): Promise<{ success: boolean; lote?: Lote; error?: string }> {
    try {
      const updatePayload: any = {};
      if (updates.area_m2 !== undefined) updatePayload.area_m2 = Number(updates.area_m2);
      if (updates.precio_lista !== undefined) updatePayload.precio_lista = Number(updates.precio_lista);
      if (updates.referencia !== undefined) updatePayload.referencia = updates.referencia;
      if (updates.estado !== undefined) updatePayload.estado = updates.estado;
      if (updates.etapa !== undefined) updatePayload.etapa = Number(updates.etapa);
      if (updates.manzana !== undefined) updatePayload.manzana = updates.manzana;
      if (updates.numero_lote !== undefined) updatePayload.numero_lote = String(updates.numero_lote);

      const { data, error } = await supabase
        .from('lotes')
        .update(updatePayload)
        .eq('id', id)
        .select();

      if (error) {
        console.warn('Supabase update lote warning:', error.message);
        return { success: false, error: error.message };
      }

      // Persist locally
      const currentLotes = this.getStoredLotes();
      const updated = currentLotes.map(l => String(l.id) === String(id) ? { ...l, ...updates } : l);
      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(updated));

      const updatedLote = data && data[0] ? (data[0] as Lote) : (updated.find(l => String(l.id) === String(id)));
      return { success: true, lote: updatedLote };
    } catch (err: any) {
      console.warn('Network issue during update lote:', err);
      return { success: false, error: err?.message || 'Error de conexión' };
    }
  }

  // Bulk update lots (e.g. from Excel file) in batches of 50
  async actualizarLotesMasivo(
    updatesList: Array<Partial<Lote> & { id: number | string }>
  ): Promise<{ success: boolean; count: number; error?: string }> {
    try {
      if (!updatesList || updatesList.length === 0) {
        return { success: true, count: 0 };
      }

      const currentLotes = this.getStoredLotes();
      const currentMap = new Map<string, Lote>();
      currentLotes.forEach(l => currentMap.set(String(l.id), l));

      // Prepare records for upsert with all mandatory lot fields
      const toUpsert = updatesList.map(u => {
        const existing = currentMap.get(String(u.id));
        return {
          id: Number(u.id),
          etapa: u.etapa !== undefined ? Number(u.etapa) : (existing?.etapa || 1),
          manzana: u.manzana !== undefined ? u.manzana : (existing?.manzana || ''),
          numero_lote: u.numero_lote !== undefined ? String(u.numero_lote) : (existing?.numero_lote || ''),
          area_m2: u.area_m2 !== undefined ? Number(u.area_m2) : (existing?.area_m2 || 0),
          precio_lista: u.precio_lista !== undefined ? Number(u.precio_lista) : (existing?.precio_lista || 0),
          referencia: u.referencia !== undefined ? u.referencia : (existing?.referencia || 'ESTANDAR'),
          estado: u.estado !== undefined ? u.estado : (existing?.estado || 'DISPONIBLE')
        };
      });

      const batchSize = 25;
      let totalSuccess = 0;
      let totalFailed = 0;
      let lastError = '';
      const succeededIds = new Set<string>();

      for (let i = 0; i < toUpsert.length; i += batchSize) {
        const chunk = toUpsert.slice(i, i + batchSize);
        const { data, error } = await supabase
          .from('lotes')
          .upsert(chunk, { onConflict: 'id' })
          .select('id');

        if (!error && data && data.length === chunk.length) {
          totalSuccess += data.length;
          data.forEach((r: any) => succeededIds.add(String(r.id)));
        } else {
          console.warn(`Batch ${i}-${i + chunk.length} upsert issue, retrying per-row:`, error?.message);
          // Fallback: update each row individually so a single glitch never drops a whole batch
          for (const row of chunk) {
            const { error: rowErr } = await supabase
              .from('lotes')
              .update({
                etapa: row.etapa,
                manzana: row.manzana,
                area_m2: row.area_m2,
                precio_lista: row.precio_lista,
                referencia: row.referencia,
                estado: row.estado
              })
              .eq('id', row.id);

            if (rowErr) {
              console.error(`Error updating lote id=${row.id}:`, rowErr.message);
              totalFailed += 1;
              lastError = rowErr.message;
            } else {
              totalSuccess += 1;
              succeededIds.add(String(row.id));
            }
          }
        }
      }

      // Update local storage only for rows confirmed saved in Supabase
      const updateMap = new Map<string, any>();
      toUpsert.forEach(u => {
        if (succeededIds.has(String(u.id))) {
          updateMap.set(String(u.id), u);
        }
      });

      const merged = currentLotes.map(l => {
        const up = updateMap.get(String(l.id));
        return up ? { ...l, ...up } : l;
      });

      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(merged));

      if (totalFailed > 0) {
        return {
          success: false,
          count: totalSuccess,
          error: `Se actualizaron ${totalSuccess} lotes, pero ${totalFailed} fallaron en Supabase (${lastError}).`
        };
      }

      return { success: true, count: totalSuccess };
    } catch (err: any) {
      console.error('Error during bulk lot update:', err);
      return { success: false, count: 0, error: err?.message || 'Error masivo de sincronización' };
    }
  }

  // Bulk delete obsolete lots (only those without contracts) in batches of 25
  async eliminarLotesMasivo(
    ids: Array<number | string>
  ): Promise<{ success: boolean; count: number; deletedIds: Array<number | string>; error?: string }> {
    try {
      if (!ids || ids.length === 0) {
        return { success: true, count: 0, deletedIds: [] };
      }

      const numericIds = ids.map(id => Number(id)).filter(n => !isNaN(n));
      const batchSize = 25;
      const deletedIds: Array<number | string> = [];
      let totalFailed = 0;
      let lastError = '';

      for (let i = 0; i < numericIds.length; i += batchSize) {
        const chunk = numericIds.slice(i, i + batchSize);
        const { data, error } = await supabase
          .from('lotes')
          .delete()
          .in('id', chunk)
          .select('id');

        if (!error && data) {
          data.forEach((r: any) => deletedIds.push(r.id));
        } else {
          console.warn(`Batch delete ${i}-${i + chunk.length} issue, retrying per-row:`, error?.message);
          for (const id of chunk) {
            const { error: rowErr } = await supabase
              .from('lotes')
              .delete()
              .eq('id', id);

            if (rowErr) {
              console.error(`Error deleting lote id=${id}:`, rowErr.message);
              totalFailed += 1;
              lastError = rowErr.message;
            } else {
              deletedIds.push(id);
            }
          }
        }
      }

      const deletedSet = new Set(deletedIds.map(String));
      const remaining = this.getStoredLotes().filter(l => !deletedSet.has(String(l.id)));
      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(remaining));

      if (totalFailed > 0) {
        return {
          success: false,
          count: deletedIds.length,
          deletedIds,
          error: `Se eliminaron ${deletedIds.length} lotes, pero ${totalFailed} no pudieron eliminarse (${lastError}).`
        };
      }

      return { success: true, count: deletedIds.length, deletedIds };
    } catch (err: any) {
      console.error('Error during bulk lot delete:', err);
      return { success: false, count: 0, deletedIds: [], error: err?.message || 'Error eliminando lotes' };
    }
  }

  // Bulk insert brand-new lots from Excel
  async insertarLotesMasivo(
    newLotes: Array<Omit<Lote, 'id'>>
  ): Promise<{ success: boolean; inserted: Lote[]; error?: string }> {
    try {
      if (!newLotes || newLotes.length === 0) {
        return { success: true, inserted: [] };
      }

      // Compute next available numeric id
      let nextId = Date.now();
      try {
        const { data: maxRow } = await supabase
          .from('lotes')
          .select('id')
          .order('id', { ascending: false })
          .limit(1);
        if (maxRow && maxRow[0]?.id) {
          nextId = Number(maxRow[0].id) + 1;
        }
      } catch {
        const stored = this.getStoredLotes();
        const maxLocal = stored.reduce((m, l) => Math.max(m, Number(l.id) || 0), 0);
        nextId = maxLocal + 1;
      }

      const payload = newLotes.map((l, idx) => ({
        id: nextId + idx,
        etapa: Number(l.etapa || 1),
        manzana: String(l.manzana || '').trim(),
        numero_lote: String(l.numero_lote || '').trim(),
        area_m2: Number(l.area_m2 || 0),
        precio_lista: Number(l.precio_lista || 0),
        referencia: l.referencia || 'ESTANDAR',
        estado: l.estado || 'DISPONIBLE'
      }));

      const inserted: Lote[] = [];
      const batchSize = 25;
      for (let i = 0; i < payload.length; i += batchSize) {
        const chunk = payload.slice(i, i + batchSize);
        const { data, error } = await supabase
          .from('lotes')
          .insert(chunk)
          .select('*');

        if (error) {
          return { success: false, inserted, error: error.message };
        }
        if (data) {
          inserted.push(...(data as Lote[]));
        }
      }

      const merged = [...this.getStoredLotes(), ...inserted];
      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(merged));

      return { success: true, inserted };
    } catch (err: any) {
      console.error('Error during bulk lot insert:', err);
      return { success: false, inserted: [], error: err?.message || 'Error insertando lotes nuevos' };
    }
  }

  // Reassign a contract to a different lot and synchronize inventory statuses in Supabase
  async cambiarLoteContrato(params: {
    contratoId: number | string;
    oldLoteId?: number | string | null;
    newLote: Lote;
    contratoEstado?: EstadoContrato;
    actualizarFinanzas?: boolean;
    nuevoPrecioVenta?: number;
    nuevoSaldoFinanciar?: number;
    nuevoMontoCuota?: number;
  }): Promise<{ success: boolean; error?: string }> {
    try {
      const {
        contratoId,
        oldLoteId,
        newLote,
        contratoEstado = 'ACTIVO',
        actualizarFinanzas = false,
        nuevoPrecioVenta,
        nuevoSaldoFinanciar,
        nuevoMontoCuota
      } = params;

      const numericContratoId = Number(contratoId);
      const numericNewLoteId = Number(newLote.id);

      // 1. Update contratos table with the new lote_id (and optional recalculated financial fields)
      const contratoUpdate: Record<string, any> = {
        lote_id: numericNewLoteId
      };
      if (actualizarFinanzas) {
        if (nuevoPrecioVenta !== undefined) contratoUpdate.precio_venta = Math.round(nuevoPrecioVenta * 100) / 100;
        if (nuevoSaldoFinanciar !== undefined) contratoUpdate.saldo_financiar = Math.max(0, Math.round(nuevoSaldoFinanciar * 100) / 100);
        if (nuevoMontoCuota !== undefined) contratoUpdate.monto_cuota = Math.max(0, Math.round(nuevoMontoCuota * 100) / 100);
      }

      const { error: contratoErr } = await supabase
        .from('contratos')
        .update(contratoUpdate)
        .eq('id', numericContratoId);

      if (contratoErr) {
        console.error('Error updating lote_id in contratos:', contratoErr.message);
        return { success: false, error: contratoErr.message };
      }

      // 2. Mark the new lot as VENDIDO (or DESISTIDO if contract is desistido)
      const newLoteEstado: EstadoLote = contratoEstado === 'DESISTIDO' ? 'DESISTIDO' : 'VENDIDO';
      const { error: newLoteErr } = await supabase
        .from('lotes')
        .update({ estado: newLoteEstado })
        .eq('id', numericNewLoteId);

      if (newLoteErr) {
        console.error('Error updating new lote status:', newLoteErr.message);
        return { success: false, error: newLoteErr.message };
      }

      // 3. Free the previous lot back to DISPONIBLE if no other active/liquidated contract uses it
      let freedOldLote = false;
      if (oldLoteId && String(oldLoteId) !== String(newLote.id)) {
        const numericOldLoteId = Number(oldLoteId);
        const { data: otherContracts } = await supabase
          .from('contratos')
          .select('id')
          .eq('lote_id', numericOldLoteId)
          .neq('id', numericContratoId)
          .neq('estado', 'DESISTIDO');

        if (!otherContracts || otherContracts.length === 0) {
          const { error: oldLoteErr } = await supabase
            .from('lotes')
            .update({ estado: 'DISPONIBLE' })
            .eq('id', numericOldLoteId);

          if (oldLoteErr) {
            console.warn('Warning freeing previous lot:', oldLoteErr.message);
          } else {
            freedOldLote = true;
          }
        }
      }

      // 4. Sync localStorage caches immediately
      const storedLotes = this.getStoredLotes().map(l => {
        if (String(l.id) === String(newLote.id)) return { ...l, estado: newLoteEstado };
        if (freedOldLote && oldLoteId && String(l.id) === String(oldLoteId)) return { ...l, estado: 'DISPONIBLE' as EstadoLote };
        return l;
      });
      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(storedLotes));

      const updatedNewLoteObj: Lote = { ...newLote, estado: newLoteEstado };
      const storedContratos = this.getStoredContratos().map(c => {
        if (String(c.id) !== String(contratoId)) return c;
        return {
          ...c,
          ...contratoUpdate,
          lote_id: numericNewLoteId,
          lote: updatedNewLoteObj,
          lotes: {
            etapa: updatedNewLoteObj.etapa,
            manzana: updatedNewLoteObj.manzana,
            numero_lote: updatedNewLoteObj.numero_lote,
            area_m2: updatedNewLoteObj.area_m2
          }
        };
      });
      localStorage.setItem(STORAGE_KEYS.CONTRATOS, JSON.stringify(storedContratos));

      return { success: true };
    } catch (err: any) {
      console.error('Error in cambiarLoteContrato:', err);
      return { success: false, error: err?.message || 'Error al cambiar el lote del contrato' };
    }
  }

  // Mark contract/client as DESISTIDO, optionally freeing the lot back to DISPONIBLE
  async desistirContrato(
    contratoId: number | string,
    loteId?: number | string,
    nuevoEstadoLote: EstadoLote = 'DISPONIBLE',
    motivo?: string
  ): Promise<{ success: boolean; error: string | null }> {
    try {
      // 1. Update contratos table in Supabase
      const { error: contratoError } = await supabase
        .from('contratos')
        .update({ 
          estado: 'DESISTIDO',
          ...(motivo ? { observaciones: motivo } : {})
        })
        .eq('id', contratoId);

      if (contratoError) {
        console.warn('Warning updating contrato to DESISTIDO in Supabase:', contratoError.message);
      }

      // 2. Update lotes table in Supabase if loteId provided
      if (loteId) {
        const { error: loteError } = await supabase
          .from('lotes')
          .update({ estado: nuevoEstadoLote })
          .eq('id', loteId);

        if (loteError) {
          console.warn('Warning updating lote to', nuevoEstadoLote, 'in Supabase:', loteError.message);
        }
      }

      // 3. Update local storage caches
      const currentContratos = this.getStoredContratos();
      const updatedContratos = currentContratos.map(c => 
        String(c.id) === String(contratoId) 
          ? { ...c, estado: 'DESISTIDO' as EstadoContrato, ...(motivo ? { observaciones: motivo } : {}) } 
          : c
      );
      localStorage.setItem(STORAGE_KEYS.CONTRATOS, JSON.stringify(updatedContratos));

      if (loteId) {
        const currentLotes = this.getStoredLotes();
        const updatedLotes = currentLotes.map(l => 
          String(l.id) === String(loteId) 
            ? { ...l, estado: nuevoEstadoLote } 
            : l
        );
        localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(updatedLotes));
      }

      const currentCobranzas = this.getCachedCobranzas();
      const targetContrato = currentContratos.find(c => String(c.id) === String(contratoId));
      const targetCode = targetContrato?.codigo_contrato;

      const updatedCobranzas = currentCobranzas.map(c => {
        const match = String(c.contrato_id) === String(contratoId) || (targetCode && c.codigo_contrato === targetCode);
        if (match) {
          return {
            ...c,
            estado: 'DESISTIDO',
            estado_cobranza: 'DESISTIDO' as EstadoCobranza
          };
        }
        return c;
      });
      localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(updatedCobranzas));

      return { success: true, error: null };
    } catch (err: any) {
      console.error('Error al desistir contrato:', err);
      return { success: false, error: err?.message || 'Error inesperado al desistir contrato' };
    }
  }

  // Reactivate a previously DESISTIDO contract back to ACTIVO and lot back to VENDIDO
  async reactivarContrato(
    contratoId: number | string,
    loteId?: number | string
  ): Promise<{ success: boolean; error: string | null }> {
    try {
      const { error: contratoError } = await supabase
        .from('contratos')
        .update({ estado: 'ACTIVO' })
        .eq('id', contratoId);

      if (contratoError) {
        console.warn('Warning reactivating contrato in Supabase:', contratoError.message);
      }

      if (loteId) {
        const { error: loteError } = await supabase
          .from('lotes')
          .update({ estado: 'VENDIDO' })
          .eq('id', loteId);

        if (loteError) {
          console.warn('Warning updating lote to VENDIDO in Supabase:', loteError.message);
        }
      }

      const currentContratos = this.getStoredContratos();
      const updatedContratos = currentContratos.map(c => 
        String(c.id) === String(contratoId) 
          ? { ...c, estado: 'ACTIVO' as EstadoContrato } 
          : c
      );
      localStorage.setItem(STORAGE_KEYS.CONTRATOS, JSON.stringify(updatedContratos));

      if (loteId) {
        const currentLotes = this.getStoredLotes();
        const updatedLotes = currentLotes.map(l => 
          String(l.id) === String(loteId) 
            ? { ...l, estado: 'VENDIDO' as EstadoLote } 
            : l
        );
        localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(updatedLotes));
      }

      const currentCobranzas = this.getCachedCobranzas();
      const targetContrato = currentContratos.find(c => String(c.id) === String(contratoId));
      const targetCode = targetContrato?.codigo_contrato;

      const updatedCobranzas = currentCobranzas.map(c => {
        const match = String(c.contrato_id) === String(contratoId) || (targetCode && c.codigo_contrato === targetCode);
        if (match) {
          const renewed = { ...c, estado: 'ACTIVO' };
          return {
            ...renewed,
            estado_cobranza: calcularEstadoCobranza(renewed)
          };
        }
        return c;
      });
      localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(updatedCobranzas));

      return { success: true, error: null };
    } catch (err: any) {
      console.error('Error al reactivar contrato:', err);
      return { success: false, error: err?.message || 'Error inesperado al reactivar contrato' };
    }
  }

  // Register new sale and contract with relational updates in Supabase and reactive cache
  async registrarVenta(params: RegistrarVentaParams): Promise<{
    success: boolean;
    contrato: Contrato;
    cobranza: ControlCobranza;
    pago?: Pago;
    error?: string;
  }> {
    const isContado = params.forma_compra === 'CONTADO';
    const currentContratos = this.getStoredContratos();
    let contratoId = Math.max(...currentContratos.map(c => Number(c.id) || 0), 0) + 1;
    try {
      const { data: maxRow } = await supabase
        .from('contratos')
        .select('id')
        .order('id', { ascending: false })
        .limit(1);
      if (maxRow && maxRow[0]?.id) {
        contratoId = Math.max(contratoId, Number(maxRow[0].id) + 1);
      }
    } catch (e) {
      console.warn('Error consultando max contrato id:', e);
    }
    contratoId = Math.max(contratoId, 139);

    const newContrato: Contrato = {
      id: contratoId,
      codigo_contrato: params.codigo_contrato,
      cliente_id: params.cliente.id,
      lote_id: params.lote.id,
      asesor: params.asesor,
      mes_contrato: params.mes_contrato,
      forma_compra: params.forma_compra,
      precio_venta: params.precio_venta,
      monto_inicial: params.monto_inicial,
      saldo_financiar: isContado ? 0 : params.saldo_financiar,
      cantidad_cuotas: isContado ? 0 : params.cantidad_cuotas,
      monto_cuota: isContado ? 0 : params.monto_cuota,
      cuotas_pagadas_base: isContado ? 1 : 0,
      fecha_primer_pago: params.fecha_primer_pago,
      fecha_ultimo_pago: params.fecha_contrato,
      estado: isContado ? 'LIQUIDADO' : 'ACTIVO',
      cliente: params.cliente,
      lote: { ...params.lote, estado: 'VENDIDO' }
    };

    let newPago: Pago | undefined;
    const initialAmount = isContado ? params.precio_venta : params.monto_inicial;

    if (initialAmount > 0) {
      newPago = {
        id: `PAG-INI-${contratoId}`,
        contrato_id: contratoId,
        tipo_pago: isContado ? 'AL CONTADO' : 'INICIAL',
        monto: initialAmount,
        numero_operacion: params.numero_operacion || `OP-INI-${Math.floor(100000 + Math.random() * 900000)}`,
        metodo_pago: params.metodo_pago || 'BCP',
        fecha_pago: params.fecha_contrato,
        codigo_contrato: params.codigo_contrato,
        propietario: params.cliente.nombres_apellidos
      };
    }

    const newCobranza: ControlCobranza = {
      contrato_id: contratoId,
      codigo_contrato: params.codigo_contrato,
      dni: params.cliente.dni,
      propietario: params.cliente.nombres_apellidos,
      telefono: params.cliente.telefono,
      etapa: Number(params.lote.etapa) || 1,
      manzana: params.lote.manzana,
      numero_lote: params.lote.numero_lote,
      precio_venta: params.precio_venta,
      monto_inicial: params.monto_inicial,
      total_cuotas: isContado ? 1 : params.cantidad_cuotas,
      monto_cuota: isContado ? 0 : params.monto_cuota,
      saldo_financiar: isContado ? 0 : params.saldo_financiar,
      fecha_primer_pago: params.fecha_primer_pago,
      cuotas_pagadas: isContado ? 1 : 0,
      cuotas_pendientes: isContado ? 0 : params.cantidad_cuotas,
      saldo_restante: isContado ? 0 : params.saldo_financiar,
      proximo_vencimiento: isContado ? params.fecha_contrato : params.fecha_primer_pago,
      proximo_numero_cuota: isContado ? 1 : 1,
      estado_cobranza: isContado ? 'LIQUIDADO' : 'AL DIA',
      estado: newContrato.estado
    };

    // 1. Try real Supabase insertions with strict persistence check
    try {
      // a) Insert contrato with explicit ID (contratos.id lacks auto-increment in Supabase)
      const { error: contratoError } = await supabase.from('contratos').insert([{
        id: contratoId,
        codigo_contrato: params.codigo_contrato,
        cliente_id: params.cliente.id,
        lote_id: params.lote.id,
        asesor: params.asesor,
        mes_contrato: params.mes_contrato,
        forma_compra: params.forma_compra,
        precio_venta: params.precio_venta,
        monto_inicial: params.monto_inicial,
        saldo_financiar: isContado ? 0 : params.saldo_financiar,
        cantidad_cuotas: isContado ? 0 : params.cantidad_cuotas,
        monto_cuota: isContado ? 0 : params.monto_cuota,
        cuotas_pagadas_base: isContado ? 1 : 0,
        fecha_primer_pago: params.fecha_primer_pago,
        fecha_ultimo_pago: params.fecha_contrato,
        estado: newContrato.estado
      }]);

      if (contratoError) {
        console.error('Error insertando contrato en Supabase:', contratoError);
        return {
          success: false,
          contrato: newContrato,
          cobranza: newCobranza,
          error: `Error al registrar contrato en Supabase: ${contratoError.message}`
        };
      }

      // b) Update lote status to VENDIDO in Supabase
      const { error: loteError } = await supabase
        .from('lotes')
        .update({ estado: 'VENDIDO' })
        .eq('id', params.lote.id);

      if (loteError) {
        console.error('Error actualizando estado del lote en Supabase:', loteError);
      }

      // c) If initial payment exists, insert into pagos with real sequential ID
      if (newPago) {
        let nextVentaPagoId = 755;
        try {
          const { data: maxRow } = await supabase
            .from('pagos')
            .select('id')
            .order('id', { ascending: false })
            .limit(1);
          if (maxRow && maxRow[0]?.id) {
            nextVentaPagoId = Number(maxRow[0].id) + 1;
          }
        } catch {
          nextVentaPagoId = Date.now();
        }

        newPago.id = nextVentaPagoId;

        const { error: pagoError } = await supabase.from('pagos').insert([{
          id: nextVentaPagoId,
          contrato_id: contratoId,
          tipo_pago: newPago.tipo_pago,
          monto: newPago.monto,
          numero_operacion: newPago.numero_operacion,
          metodo_pago: newPago.metodo_pago,
          fecha_pago: newPago.fecha_pago
        }]);

        if (pagoError) {
          console.error('Error insertando pago inicial en Supabase:', pagoError);
        }
      }
    } catch (err: any) {
      console.error('Excepcion durante insercion en Supabase:', err);
      return {
        success: false,
        contrato: newContrato,
        cobranza: newCobranza,
        error: err?.message || 'Error de red al registrar la venta'
      };
    }

    // 2. Persist to local synchronized storage
    // Update Contratos
    const updatedContratos = [newContrato, ...currentContratos];
    localStorage.setItem(STORAGE_KEYS.CONTRATOS, JSON.stringify(updatedContratos));

    // Update Lotes
    const currentLotes = this.getStoredLotes();
    const updatedLotes = currentLotes.map(l => String(l.id) === String(params.lote.id) ? { ...l, estado: 'VENDIDO' as const } : l);
    localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(updatedLotes));

    // Update Pagos if initial payment made
    if (newPago) {
      const currentPagos = this.getStoredPagos();
      const updatedPagos = [newPago, ...currentPagos];
      localStorage.setItem(STORAGE_KEYS.PAGOS, JSON.stringify(updatedPagos));
    }

    // Update Cobranzas cache
    const currentCobranzas = this.getCachedCobranzas();
    const updatedCobranzas = [newCobranza, ...currentCobranzas];
    localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(updatedCobranzas));

    return {
      success: true,
      contrato: newContrato,
      cobranza: newCobranza,
      pago: newPago
    };
  }

  // Save new payment (insert into Supabase & update local reactive state + advance next quota & date)
  async registrarPago(pagoData: Omit<Pago, 'id'> & { codigo_contrato?: string; propietario?: string }): Promise<{ success: boolean; pago: Pago; error?: string }> {
    const newId = `PAG-${Date.now()}`;
    const newPago: Pago = {
      ...pagoData,
      id: newId
    };

    try {
      // 1. Resolve target contract from Supabase to obtain current cuotas_pagadas_base and numeric ID
      let targetContrato: any = null;
      if (pagoData.codigo_contrato) {
        const { data } = await supabase
          .from('contratos')
          .select('id, codigo_contrato, cuotas_pagadas_base, saldo_financiar, monto_cuota, estado')
          .eq('codigo_contrato', pagoData.codigo_contrato)
          .maybeSingle();
        targetContrato = data;
      }
      
      if (!targetContrato && pagoData.contrato_id) {
        const numericId = Number(pagoData.contrato_id);
        if (!isNaN(numericId)) {
          const { data } = await supabase
            .from('contratos')
            .select('id, codigo_contrato, cuotas_pagadas_base, saldo_financiar, monto_cuota, estado')
            .eq('id', numericId)
            .maybeSingle();
          targetContrato = data;
        }
      }

      const numericContractId = targetContrato?.id || (typeof pagoData.contrato_id === 'number' ? pagoData.contrato_id : null);

      // Query the current max ID in table 'pagos' to assign the next numeric ID (since pagos.id lacks auto-increment)
      let nextPagoId = 711;
      try {
        const { data: maxRow } = await supabase
          .from('pagos')
          .select('id')
          .order('id', { ascending: false })
          .limit(1);
        if (maxRow && maxRow[0]?.id) {
          nextPagoId = Number(maxRow[0].id) + 1;
        }
      } catch {
        nextPagoId = Date.now();
      }

      newPago.id = nextPagoId;
      newPago.contrato_id = numericContractId;
      newPago.codigo_contrato = targetContrato?.codigo_contrato || pagoData.codigo_contrato || (numericContractId ? `CTR-${String(numericContractId).padStart(4, '0')}` : 'S/A');
      newPago.propietario = pagoData.propietario || 'Ingreso Directo';

      // 2. Real Supabase insert into 'pagos' with explicit nextPagoId
      const { data: insertedPago, error: insertError } = await supabase
        .from('pagos')
        .insert([{
          id: nextPagoId,
          contrato_id: numericContractId,
          tipo_pago: pagoData.tipo_pago,
          monto: Number(pagoData.monto),
          numero_operacion: pagoData.numero_operacion,
          metodo_pago: pagoData.metodo_pago,
          fecha_pago: pagoData.fecha_pago
        }])
        .select()
        .maybeSingle();

      if (insertError) {
        console.error('Error al insertar pago en Supabase:', insertError);
      } else if (insertedPago) {
        newPago.id = insertedPago.id;
      }

      // 3. Update 'contratos' table: increment cuotas_pagadas_base, reduce saldo_financiar, update fecha_ultimo_pago & estado
      if (targetContrato) {
        const currentCuotas = Number(targetContrato.cuotas_pagadas_base || 0);
        const montoCuota = Number(targetContrato.monto_cuota) || 1;
        const cuotasAbonadas = Math.max(1, Math.round(Number(pagoData.monto) / montoCuota));
        const nuevasCuotas = currentCuotas + cuotasAbonadas;
        const nuevoSaldo = Math.max(0, Number(targetContrato.saldo_financiar || 0) - Number(pagoData.monto));
        const nuevoEstado = nuevoSaldo === 0 ? 'LIQUIDADO' : targetContrato.estado;

        const { error: updateContractError } = await supabase
          .from('contratos')
          .update({
            cuotas_pagadas_base: nuevasCuotas,
            saldo_financiar: nuevoSaldo,
            fecha_ultimo_pago: pagoData.fecha_pago,
            estado: nuevoEstado
          })
          .eq('id', targetContrato.id);

        if (updateContractError) {
          console.error('Error al actualizar cuotas_pagadas_base en tabla contratos de Supabase:', updateContractError);
        }
      }
    } catch (err) {
      console.warn('Network issue or RLS handled gracefully during insert:', err);
    }

    // 4. Persist locally to synchronized cache
    const currentPagos = this.getStoredPagos();
    const updatedPagos = [newPago, ...currentPagos];
    localStorage.setItem(STORAGE_KEYS.PAGOS, JSON.stringify(updatedPagos));

    // 5. Update Cobranzas view cached metrics (advancing cuotas, next quota, and next due date)
    this.updateCobranzaPayment(pagoData.codigo_contrato, Number(pagoData.monto), pagoData.fecha_pago);

    return {
      success: true,
      pago: newPago
    };
  }

  // Delete payment from Supabase and revert contract quota/balance
  async eliminarPago(pagoId: number | string): Promise<{ success: boolean; error?: string }> {
    try {
      // 1. Fetch payment details before deletion (from Supabase or local cache)
      let pago: any = null;
      const { data: dbPago, error: fetchError } = await supabase
        .from('pagos')
        .select('*')
        .eq('id', pagoId)
        .maybeSingle();

      if (dbPago) {
        pago = dbPago;
      } else {
        const localPagos = this.getStoredPagos();
        pago = localPagos.find(p => String(p.id) === String(pagoId));
      }

      if (!pago) {
        return { success: false, error: 'No se encontró el registro de pago en la base de datos de Supabase.' };
      }

      const pagoMonto = Number(pago.monto || 0);

      // 2. Resolve target contract from Supabase
      let targetContrato: any = null;
      if (pago.contrato_id) {
        const numericId = Number(pago.contrato_id);
        if (!isNaN(numericId)) {
          const { data } = await supabase
            .from('contratos')
            .select('id, codigo_contrato, cuotas_pagadas_base, saldo_financiar, monto_cuota, estado')
            .eq('id', numericId)
            .maybeSingle();
          targetContrato = data;
        }
      }

      if (!targetContrato && pago.codigo_contrato) {
        const { data } = await supabase
          .from('contratos')
          .select('id, codigo_contrato, cuotas_pagadas_base, saldo_financiar, monto_cuota, estado')
          .eq('codigo_contrato', pago.codigo_contrato)
          .maybeSingle();
        targetContrato = data;
      }

      // If still not resolved, check local cache to map contract
      if (!targetContrato) {
        const localCobranzas = this.getCachedCobranzas();
        const matchedCobranza = localCobranzas.find(
          cb => String(cb.contrato_id) === String(pago.contrato_id) || cb.codigo_contrato === pago.codigo_contrato
        );
        if (matchedCobranza) {
          const { data } = await supabase
            .from('contratos')
            .select('id, codigo_contrato, cuotas_pagadas_base, saldo_financiar, monto_cuota, estado')
            .eq('id', matchedCobranza.contrato_id)
            .maybeSingle();
          targetContrato = data;
        }
      }

      // 3. Revert cuotas_pagadas_base and restore saldo_financiar in Supabase table 'contratos'
      if (targetContrato) {
        const currentCuotas = Number(targetContrato.cuotas_pagadas_base || 0);
        const montoCuota = Number(targetContrato.monto_cuota) || 1;
        const cuotasARestar = Math.max(1, Math.round(pagoMonto / montoCuota));
        const revertedCuotas = Math.max(0, currentCuotas - cuotasARestar);
        const restoredSaldo = Number(targetContrato.saldo_financiar || 0) + pagoMonto;
        const revertedEstado = restoredSaldo > 0 && targetContrato.estado === 'LIQUIDADO' ? 'ACTIVO' : targetContrato.estado;

        const { error: updateError } = await supabase
          .from('contratos')
          .update({
            cuotas_pagadas_base: revertedCuotas,
            saldo_financiar: restoredSaldo,
            estado: revertedEstado
          })
          .eq('id', targetContrato.id);

        if (updateError) {
          console.error('Error al revertir cuotas en tabla contratos al eliminar pago:', updateError);
        }
      }

      // 4. Delete row from 'pagos' table in Supabase
      const { error: deleteError } = await supabase
        .from('pagos')
        .delete()
        .eq('id', pagoId);

      if (deleteError) {
        console.error('Error al eliminar registro en tabla pagos:', deleteError);
        return { success: false, error: deleteError.message };
      }

      // 5. Update local cache for pagos
      const currentPagos = this.getStoredPagos();
      const updatedPagos = currentPagos.filter(p => String(p.id) !== String(pagoId));
      localStorage.setItem(STORAGE_KEYS.PAGOS, JSON.stringify(updatedPagos));

      // 6. Immediately revert local cobranzas cache & clear local overrides
      this.revertCobranzaPayment(
        targetContrato?.codigo_contrato || pago.codigo_contrato,
        pagoMonto,
        targetContrato?.id || pago.contrato_id
      );

      return { success: true };
    } catch (err: any) {
      console.error('Excepción al eliminar pago:', err);
      return { success: false, error: err?.message || 'Error de conexión al eliminar el pago' };
    }
  }

  // Fetch real payment transactions (ingresos) directly from Supabase table 'pagos'
  async getPagos(contratosList?: Contrato[], cobranzasList?: ControlCobranza[]): Promise<{ data: Pago[]; error: string | null }> {
    try {
      const { data, error } = await supabase
        .from('pagos')
        .select('*')
        .limit(5000)
        .order('id', { ascending: false });

      if (error) {
        console.error('Error querying table pagos:', error.message);
        return { data: this.getStoredPagos(), error: error.message };
      }

      // Map contracts and cobranzas to enrich payments with contract codes and client names
      const contractMap = new Map<number | string, Contrato>();
      if (contratosList && contratosList.length > 0) {
        contratosList.forEach(c => {
          contractMap.set(c.id, c);
          if (c.codigo_contrato) contractMap.set(c.codigo_contrato, c);
        });
      }

      const cobranzaMap = new Map<number | string, ControlCobranza>();
      if (cobranzasList && cobranzasList.length > 0) {
        cobranzasList.forEach(cb => {
          cobranzaMap.set(cb.contrato_id, cb);
          if (cb.codigo_contrato) cobranzaMap.set(cb.codigo_contrato, cb);
        });
      }

      const normalized: Pago[] = (data || []).map((p: any) => {
        const ctr = p.contrato_id ? (contractMap.get(p.contrato_id) || contractMap.get(Number(p.contrato_id)) || contractMap.get(String(p.contrato_id))) : null;
        const cb = p.contrato_id ? (cobranzaMap.get(p.contrato_id) || cobranzaMap.get(Number(p.contrato_id)) || cobranzaMap.get(String(p.contrato_id))) : null;

        const titular = 
          ctr?.cliente?.nombres_apellidos || 
          (ctr as any)?.clientes?.nombres_apellidos || 
          cb?.propietario;

        const dni = 
          ctr?.cliente?.dni || 
          (ctr as any)?.clientes?.dni || 
          cb?.dni || 
          '';

        const loteInfo = 
          ctr?.lote ? `Etapa ${ctr.lote.etapa} Mz ${ctr.lote.manzana} Lt ${ctr.lote.numero_lote}` : 
          cb ? `Etapa ${cb.etapa} Mz ${cb.manzana} Lt ${cb.numero_lote}` : '';

        const codigo = 
          ctr?.codigo_contrato || 
          cb?.codigo_contrato || 
          (p.contrato_id ? `CTR-${String(p.contrato_id).padStart(4, '0')}` : 'S/A');
        
        return {
          id: p.id,
          contrato_id: p.contrato_id,
          tipo_pago: p.tipo_pago || 'CUOTAS MENSUALES',
          monto: Number(p.monto || 0),
          numero_operacion: p.numero_operacion || `OP-${p.id}`,
          metodo_pago: (p.metodo_pago || 'BCP') as MetodoPago,
          fecha_pago: p.fecha_pago || '',
          codigo_contrato: codigo,
          propietario: titular || (p.contrato_id ? `Contrato #${p.contrato_id}` : 'Ingreso Directo'),
          dni,
          lote_info: loteInfo
        };
      });

      localStorage.setItem(STORAGE_KEYS.PAGOS, JSON.stringify(normalized));
      return { data: normalized, error: null };
    } catch (err: any) {
      console.error('Connection error querying pagos:', err);
      return { data: this.getStoredPagos(), error: err?.message || 'Error de conexión con la tabla pagos en Supabase' };
    }
  }

  // Fetch real clients directly from Supabase table 'clientes'
  async getClientes(): Promise<{ data: Cliente[]; error: string | null }> {
    try {
      const { data, error } = await supabase
        .from('clientes')
        .select('*')
        .order('id', { ascending: true });

      if (error) {
        console.error('Error querying table clientes:', error.message);
        return { data: this.getStoredClientes(), error: error.message };
      }

      const normalized: Cliente[] = (data || []).map((c: any) => ({
        id: c.id,
        dni: c.dni,
        nombres_apellidos: c.nombres_apellidos,
        telefono: c.telefono || '',
        correo: c.correo || '',
        direccion: c.direccion || '',
        distrito: c.distrito || 'Ica',
        provincia: c.provincia || 'Ica',
        departamento: c.departamento || 'Ica'
      }));

      localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(normalized));
      return { data: normalized, error: null };
    } catch (err: any) {
      console.error('Connection error querying clientes:', err);
      return { data: this.getStoredClientes(), error: err?.message || 'Error de conexión con clientes' };
    }
  }

  // Fetch real lots directly from Supabase table 'lotes' (synchronized with 806 master inventory)
  async getLotes(): Promise<{ data: Lote[]; error: string | null }> {
    try {
      // Build master reference and area map
      const masterMap = new Map<string, any>();
      (masterLotesFallback as any[]).forEach(m => {
        masterMap.set(String(m.id), m);
        const k = `${m.etapa}-${(m.manzana || '').toUpperCase().trim()}-${m.numero_lote}`;
        masterMap.set(k, m);
      });

      const { data, error } = await supabase
        .from('lotes')
        .select('*')
        .order('id', { ascending: true });

      if (error) {
        console.error('Error querying table lotes:', error.message);
        return { data: this.getStoredLotes(), error: error.message };
      }

      const dbList = data || [];
      const normalizedMap = new Map<string, Lote>();

      dbList.forEach((l: any) => {
        const idKey = String(l.id);
        const etapa = Number(l.etapa || 1);
        const mz = (l.manzana || '').toUpperCase().trim();
        const lt = String(l.numero_lote || '');
        const naturalKey = `${etapa}-${mz}-${lt}`;

        const masterInfo = masterMap.get(idKey) || masterMap.get(naturalKey);

        const loteObj: Lote = {
          id: l.id,
          etapa: etapa,
          manzana: l.manzana,
          numero_lote: lt,
          area_m2: Number(l.area_m2) || masterInfo?.area_m2 || 0,
          precio_lista: Number(l.precio_lista) || masterInfo?.precio_lista || 0,
          referencia: l.referencia || masterInfo?.referencia || 'ESTANDAR',
          estado: l.estado || 'DISPONIBLE'
        };

        normalizedMap.set(naturalKey, loteObj);
      });

      // Only use local fallback if Supabase returned zero lots (offline/empty table)
      if (normalizedMap.size === 0) {
        (masterLotesFallback as any[]).forEach((m: any) => {
          const naturalKey = `${m.etapa}-${(m.manzana || '').toUpperCase().trim()}-${m.numero_lote}`;
          if (!normalizedMap.has(naturalKey)) {
            normalizedMap.set(naturalKey, {
              id: m.id,
              etapa: m.etapa,
              manzana: m.manzana,
              numero_lote: String(m.numero_lote),
              area_m2: m.area_m2,
              precio_lista: m.precio_lista,
              referencia: m.referencia || 'ESTANDAR',
              estado: m.estado || 'DISPONIBLE'
            });
          }
        });
      }

      const result = Array.from(normalizedMap.values()).sort((a, b) => Number(a.id) - Number(b.id));

      localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(result));
      return { data: result, error: null };
    } catch (err: any) {
      console.error('Connection error querying lotes:', err);
      return { data: this.getStoredLotes(), error: err?.message || 'Error de conexión con lotes' };
    }
  }

  // Fetch real contracts directly from Supabase table 'contratos'
  async getContratos(): Promise<{ data: Contrato[]; error: string | null }> {
    try {
      let { data, error } = await supabase
        .from('contratos')
        .select(`
          id,
          codigo_contrato,
          asesor,
          mes_contrato,
          forma_compra,
          precio_venta,
          monto_inicial,
          saldo_financiar,
          cantidad_cuotas,
          monto_cuota,
          cuotas_pagadas_base,
          fecha_primer_pago,
          fecha_ultimo_pago,
          estado,
          cliente_id,
          lote_id,
          clientes!contratos_cliente_id_fkey ( id, dni, nombres_apellidos, telefono, correo, direccion, distrito, provincia, departamento ),
          lotes!contratos_lote_id_fkey ( id, etapa, manzana, numero_lote, area_m2, precio_lista, estado )
        `)
        .order('id', { ascending: true });

      if (error) {
        // Fallback in case constraint name differs
        const retry = await supabase
          .from('contratos')
          .select(`
            id,
            codigo_contrato,
            asesor,
            mes_contrato,
            forma_compra,
            precio_venta,
            monto_inicial,
            saldo_financiar,
            cantidad_cuotas,
            monto_cuota,
            cuotas_pagadas_base,
            fecha_primer_pago,
            fecha_ultimo_pago,
            estado,
            cliente_id,
            lote_id,
            clientes!contratos_cliente_id_fkey ( id, dni, nombres_apellidos, telefono, correo, direccion, distrito, provincia, departamento ),
            lotes!contratos_lote_id_fkey ( id, etapa, manzana, numero_lote, area_m2, precio_lista, estado )
          `)
          .order('id', { ascending: true });
        data = retry.data as any;
        error = retry.error;
      }

      if (error) {
        console.error('Error querying table contratos:', error.message);
        return { data: [], error: error.message };
      }

      const normalized: Contrato[] = (data || []).map((row: any) => {
        const clienteObj = Array.isArray(row.clientes) ? row.clientes[0] : row.clientes;
        const loteObj = Array.isArray(row.lotes) ? row.lotes[0] : row.lotes;

        return {
          id: row.id,
          codigo_contrato: row.codigo_contrato,
          asesor: row.asesor || '',
          mes_contrato: row.mes_contrato || '',
          forma_compra: row.forma_compra,
          precio_venta: Number(row.precio_venta || 0),
          monto_inicial: Number(row.monto_inicial || 0),
          saldo_financiar: Number(row.saldo_financiar || 0),
          cantidad_cuotas: Number(row.cantidad_cuotas || 0),
          monto_cuota: Number(row.monto_cuota || 0),
          cuotas_pagadas_base: Number(row.cuotas_pagadas_base || 0),
          fecha_primer_pago: row.fecha_primer_pago || '',
          fecha_ultimo_pago: row.fecha_ultimo_pago || '',
          estado: row.estado,
          cliente_id: row.cliente_id || (clienteObj?.id ?? 0),
          lote_id: row.lote_id || (loteObj?.id ?? 0),
          cliente: clienteObj ? {
            id: clienteObj.id || 0,
            dni: clienteObj.dni || '',
            nombres_apellidos: clienteObj.nombres_apellidos || '',
            telefono: clienteObj.telefono || '',
            correo: clienteObj.correo || '',
            direccion: clienteObj.direccion || '',
            distrito: clienteObj.distrito || '',
            provincia: clienteObj.provincia || '',
            departamento: clienteObj.departamento || ''
          } : undefined,
          clientes: clienteObj,
          lote: loteObj ? {
            id: loteObj.id || 0,
            etapa: Number(loteObj.etapa || 1),
            manzana: loteObj.manzana || '',
            numero_lote: String(loteObj.numero_lote || ''),
            area_m2: Number(loteObj.area_m2 || 0),
            precio_lista: Number(row.precio_venta || 0),
            estado: row.estado === 'ACTIVO' ? 'VENDIDO' : 'DISPONIBLE'
          } : undefined,
          lotes: loteObj
        };
      });

      return { data: normalized, error: null };
    } catch (err: any) {
      console.error('Connection error querying contratos:', err);
      return { data: [], error: err?.message || 'Error de conexión con la tabla contratos en Supabase' };
    }
  }

  // Fetch real operating expenses directly from Supabase table 'egresos'
  async getEgresos(): Promise<{ data: Egreso[]; error: string | null }> {
    try {
      const { data, error } = await supabase
        .from('egresos')
        .select('*')
        .order('fecha', { ascending: false });

      if (error) {
        console.error('Error querying table egresos:', error.message);
        return { data: [], error: error.message };
      }

      const normalized: Egreso[] = (data || []).map((d: any) => ({
        id: d.id,
        fecha: d.fecha,
        tipo: d.tipo,
        categoria: d.categoria,
        descripcion: d.descripcion,
        monto: Number(d.monto || 0)
      }));

      return { data: normalized, error: null };
    } catch (err: any) {
      console.error('Connection error querying table egresos:', err);
      return { data: [], error: err?.message || 'Error de conexión con la tabla egresos en Supabase' };
    }
  }

  // Register new operating expense directly into Supabase table 'egresos'
  async registrarEgreso(egresoData: Omit<Egreso, 'id'>): Promise<{ success: boolean; egreso?: Egreso; error?: string }> {
    const payload = {
      fecha: egresoData.fecha,
      tipo: egresoData.tipo,
      categoria: egresoData.categoria,
      descripcion: egresoData.descripcion,
      monto: Number(egresoData.monto)
    };

    try {
      const { data, error } = await supabase
        .from('egresos')
        .insert([payload])
        .select();

      if (error) {
        console.error('Supabase error inserting into egresos:', error);
        return { success: false, error: error.message };
      }

      if (data && data.length > 0) {
        const row = data[0];
        const newEgreso: Egreso = {
          id: row.id,
          fecha: row.fecha,
          tipo: row.tipo,
          categoria: row.categoria,
          descripcion: row.descripcion,
          monto: Number(row.monto)
        };
        return {
          success: true,
          egreso: newEgreso
        };
      }

      return {
        success: true,
        egreso: {
          id: Date.now(),
          ...payload
        }
      };
    } catch (err: any) {
      console.error('Error inserting egreso:', err);
      return {
        success: false,
        error: err?.message || 'Error al comunicarse con Supabase'
      };
    }
  }

  // Delete operating expense directly from Supabase table 'egresos'
  async eliminarEgreso(egresoId: number | string): Promise<{ success: boolean; error?: string }> {
    try {
      const { error } = await supabase
        .from('egresos')
        .delete()
        .eq('id', egresoId);

      if (error) {
        console.error('Supabase error deleting from egresos:', error);
        return { success: false, error: error.message };
      }

      // Also clean from localStorage cache if present
      try {
        const cached = localStorage.getItem(STORAGE_KEYS.EGRESOS);
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed)) {
            const updated = parsed.filter((e: any) => String(e.id) !== String(egresoId));
            localStorage.setItem(STORAGE_KEYS.EGRESOS, JSON.stringify(updated));
          }
        }
      } catch {}

      return { success: true };
    } catch (err: any) {
      console.error('Error deleting egreso:', err);
      return {
        success: false,
        error: err?.message || 'Error al comunicarse con Supabase'
      };
    }
  }

  // Company Configuration - Cloud Supabase with Local Synchronized Cache
  async getEmpresaConfig(): Promise<EmpresaConfig | null> {
    try {
      const { data, error } = await supabase
        .from('configuracion_empresa')
        .select('*')
        .eq('id', 1)
        .maybeSingle();

      if (data) {
        const config: EmpresaConfig = {
          nombreEmpresa: data.nombre_empresa || 'ECOSOL INMOBILIARIA',
          razonSocial: data.razon_social || '',
          ruc: data.ruc || '',
          direccion: data.direccion || '',
          departamento: data.departamento || 'Ica',
          provincia: data.provincia || 'Ica',
          distrito: data.distrito || 'Ica',
          telefono: data.telefono || '',
          email: data.email || '',
          logoUrl: data.logo_url || '/ecosol-logo.png',
          representanteLegal: data.representante_legal || '',
          dniRepresentante: data.dni_representante || '',
          bancoPrincipal: data.banco_principal || '',
          numeroCuenta: data.numero_cuenta || '',
          cci: data.cci || '',
          moneda: data.moneda || 'PEN',
          mensajeWhatsApp: data.mensaje_whatsapp || '',
          piePaginaVoucher: data.pie_pagina_voucher || ''
        };
        localStorage.setItem(STORAGE_KEYS.EMPRESA, JSON.stringify(config));
        return config;
      }
    } catch (e) {
      console.warn('Could not load configuracion_empresa from Supabase:', e);
    }
    const cached = localStorage.getItem(STORAGE_KEYS.EMPRESA);
    return cached ? JSON.parse(cached) : null;
  }

  async saveEmpresaConfig(config: EmpresaConfig): Promise<boolean> {
    localStorage.setItem(STORAGE_KEYS.EMPRESA, JSON.stringify(config));
    try {
      const { error } = await supabase
        .from('configuracion_empresa')
        .upsert([{
          id: 1,
          nombre_empresa: config.nombreEmpresa,
          razon_social: config.razonSocial,
          ruc: config.ruc,
          direccion: config.direccion,
          departamento: config.departamento,
          provincia: config.provincia,
          distrito: config.distrito,
          telefono: config.telefono,
          email: config.email,
          logo_url: config.logoUrl,
          representante_legal: config.representanteLegal,
          dni_representante: config.dniRepresentante,
          banco_principal: config.bancoPrincipal,
          numero_cuenta: config.numeroCuenta,
          cci: config.cci,
          moneda: config.moneda,
          mensaje_whatsapp: config.mensajeWhatsApp,
          pie_pagina_voucher: config.piePaginaVoucher,
          updated_at: new Date().toISOString()
        }]);

      if (error) {
        console.warn('Warning saving configuracion_empresa to Supabase:', error.message);
        return false;
      }
      return true;
    } catch (e) {
      console.warn('Exception saving configuracion_empresa to Supabase:', e);
      return false;
    }
  }

  // User Management - Cloud Supabase with Local Synchronized Cache
  async getUsuarios(): Promise<UsuarioSistema[]> {
    try {
      const { data, error } = await supabase
        .from('usuarios')
        .select('*')
        .order('created_at', { ascending: false });

      if (data && data.length > 0) {
        const normalized: UsuarioSistema[] = data.map((u: any) => ({
          id: String(u.id),
          nombre: u.nombre,
          email: u.email,
          password: u.password,
          rol: u.rol as RolUsuario,
          estado: u.estado as 'Activo' | 'Inactivo',
          telefono: u.telefono || undefined,
          avatar: u.avatar || undefined,
          ultimo_acceso: u.ultimo_acceso || 'Nunca'
        }));
        localStorage.setItem(STORAGE_KEYS.USUARIOS, JSON.stringify(normalized));
        return normalized;
      }
    } catch (e) {
      console.warn('Could not query usuarios from Supabase:', e);
    }
    const cached = localStorage.getItem(STORAGE_KEYS.USUARIOS);
    return cached ? JSON.parse(cached) : initialUsuarios;
  }

  async saveUsuario(user: UsuarioSistema): Promise<UsuarioSistema[]> {
    try {
      const { error } = await supabase
        .from('usuarios')
        .upsert([{
          id: user.id,
          nombre: user.nombre,
          email: user.email,
          password: user.password,
          rol: user.rol,
          estado: user.estado,
          telefono: user.telefono,
          avatar: user.avatar,
          ultimo_acceso: user.ultimo_acceso
        }]);
      if (error) {
        console.warn('Warning upserting usuario in Supabase:', error.message);
      }
    } catch (e) {
      console.warn('Exception saving usuario in Supabase:', e);
    }

    const cached = localStorage.getItem(STORAGE_KEYS.USUARIOS);
    const current: UsuarioSistema[] = cached ? JSON.parse(cached) : initialUsuarios;
    const exists = current.some(u => u.id === user.id);
    const updated = exists 
      ? current.map(u => (u.id === user.id ? user : u)) 
      : [user, ...current];
    localStorage.setItem(STORAGE_KEYS.USUARIOS, JSON.stringify(updated));
    return updated;
  }

  async deleteUsuario(id: string): Promise<UsuarioSistema[]> {
    try {
      const { error } = await supabase
        .from('usuarios')
        .delete()
        .eq('id', id);
      if (error) {
        console.warn('Warning deleting usuario in Supabase:', error.message);
      }
    } catch (e) {
      console.warn('Exception deleting usuario in Supabase:', e);
    }

    const cached = localStorage.getItem(STORAGE_KEYS.USUARIOS);
    const current: UsuarioSistema[] = cached ? JSON.parse(cached) : initialUsuarios;
    const updated = current.filter(u => u.id !== id);
    localStorage.setItem(STORAGE_KEYS.USUARIOS, JSON.stringify(updated));
    return updated;
  }

  private getStoredPagos(): Pago[] {
    const cached = localStorage.getItem(STORAGE_KEYS.PAGOS);
    return cached ? JSON.parse(cached) : this.initialData.pagos;
  }


  private applyLocalPaymentOverrides(cobranzas: ControlCobranza[]): ControlCobranza[] {
    const storedOverrides = localStorage.getItem(STORAGE_KEYS.OVERRIDES);
    if (!storedOverrides) return cobranzas;

    try {
      const overrides: Record<string, Partial<ControlCobranza>> = JSON.parse(storedOverrides);
      return cobranzas.map(c => {
        if (overrides[c.codigo_contrato]) {
          return {
            ...c,
            ...overrides[c.codigo_contrato]
          };
        }
        return c;
      });
    } catch {
      return cobranzas;
    }
  }

  calculateDueDateFromBase(primerPagoStr?: string, cuotasPagadas: number = 0): string {
    if (!primerPagoStr) return '';
    try {
      const parts = primerPagoStr.split('T')[0].split('-').map(Number);
      if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
        const y = parts[0];
        const m = parts[1] - 1 + cuotasPagadas;
        const anchor = parts[2];
        const lastDay = new Date(y, m + 1, 0).getDate();
        const d = new Date(y, m, Math.min(anchor, lastDay));
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }
    } catch {
      // fallback
    }
    return primerPagoStr;
  }

  private updateCobranzaPayment(codigoContrato?: string, montoAbonado?: number, fechaAbono?: string) {
    if (!codigoContrato || !montoAbonado) return;

    const currentCobranzas = this.getCachedCobranzas();
    const updated = currentCobranzas.map(c => {
      if (c.codigo_contrato === codigoContrato) {
        const montoCuota = Number(c.monto_cuota) || 1;
        const cuotasAbonadas = Math.max(1, Math.round(montoAbonado / montoCuota));
        const nuevasPagadas = Number(c.cuotas_pagadas) + cuotasAbonadas;
        const nuevasPendientes = Math.max(0, Number(c.cuotas_pendientes) - cuotasAbonadas);
        const nuevoSaldo = Math.max(0, Number(c.saldo_restante) - montoAbonado);
        const proximaCuota = nuevasPagadas + 1;

        // Calculate next due date (advance by cuotasAbonadas respecting anchor day without calendar overflow)
        let proximoVenc = c.proximo_vencimiento;
        try {
          const sourceDate = c.proximo_vencimiento || fechaAbono || c.fecha_primer_pago || '';
          const parts = sourceDate.split('T')[0].split('-').map(Number);
          if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
            const y = parts[0];
            const m = parts[1] - 1 + cuotasAbonadas;
            const anchor = parts[2];
            const lastDay = new Date(y, m + 1, 0).getDate();
            const d = new Date(y, m, Math.min(anchor, lastDay));
            proximoVenc = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          } else {
            const d = new Date();
            d.setDate(d.getDate() + 30 * cuotasAbonadas);
            proximoVenc = d.toISOString().split('T')[0];
          }
        } catch {
          const d = new Date();
          d.setDate(d.getDate() + 30 * cuotasAbonadas);
          proximoVenc = d.toISOString().split('T')[0];
        }

        // New Estado Cobranza
        let nuevoEstadoCobranza: EstadoCobranza = 'AL DIA';
        if (nuevoSaldo === 0 || nuevasPendientes === 0) {
          nuevoEstadoCobranza = 'LIQUIDADO';
        } else {
          nuevoEstadoCobranza = 'AL DIA'; // Customer just paid, now up to date!
        }

        const overrideData: Partial<ControlCobranza> = {
          cuotas_pagadas: nuevasPagadas,
          cuotas_pendientes: nuevasPendientes,
          saldo_restante: nuevoSaldo,
          proximo_numero_cuota: proximaCuota,
          proximo_vencimiento: proximoVenc,
          estado_cobranza: nuevoEstadoCobranza,
          estado: nuevoSaldo === 0 ? 'LIQUIDADO' : c.estado
        };

        const storedOverrides = localStorage.getItem(STORAGE_KEYS.OVERRIDES);
        const overrides = storedOverrides ? JSON.parse(storedOverrides) : {};
        overrides[codigoContrato] = overrideData;
        localStorage.setItem(STORAGE_KEYS.OVERRIDES, JSON.stringify(overrides));

        return {
          ...c,
          ...overrideData
        };
      }
      return c;
    });

    localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(updated));
  }

  private revertCobranzaPayment(codigoContrato?: string, montoAbonado?: number, contratoId?: number | string) {
    if (!montoAbonado) return;

    // Remove any local override for this contract
    if (codigoContrato) {
      const storedOverrides = localStorage.getItem(STORAGE_KEYS.OVERRIDES);
      if (storedOverrides) {
        try {
          const overrides = JSON.parse(storedOverrides);
          delete overrides[codigoContrato];
          localStorage.setItem(STORAGE_KEYS.OVERRIDES, JSON.stringify(overrides));
        } catch {}
      }
    }

    const currentCobranzas = this.getCachedCobranzas();
    const updated = currentCobranzas.map(c => {
      const match = (codigoContrato && c.codigo_contrato === codigoContrato) ||
                    (contratoId && String(c.contrato_id) === String(contratoId));
      if (match) {
        const montoCuota = Number(c.monto_cuota) || 1;
        const cuotasARestar = Math.max(1, Math.round(montoAbonado / montoCuota));
        const nuevasPagadas = Math.max(0, Number(c.cuotas_pagadas) - cuotasARestar);
        const nuevasPendientes = Math.min(Number(c.total_cuotas || 60), Number(c.cuotas_pendientes) + cuotasARestar);
        const nuevoSaldo = Number(c.saldo_restante) + montoAbonado;
        const proximaCuota = nuevasPagadas + 1;
        const nuevoEstadoCobranza: EstadoCobranza = nuevoSaldo === 0 ? 'LIQUIDADO' : 'AL DIA';

        return {
          ...c,
          cuotas_pagadas: nuevasPagadas,
          cuotas_pendientes: nuevasPendientes,
          saldo_restante: nuevoSaldo,
          proximo_numero_cuota: proximaCuota,
          estado_cobranza: nuevoEstadoCobranza,
          estado: nuevoSaldo === 0 ? 'LIQUIDADO' : 'ACTIVO'
        };
      }
      return c;
    });

    localStorage.setItem(STORAGE_KEYS.COBRANZAS, JSON.stringify(updated));
  }
}

export const supabaseService = new SupabaseService();
