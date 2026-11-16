import React, { useState, useMemo, useRef } from 'react';
import { useData } from '../../context/DataContext';
import { UsuarioSistema, RolUsuario } from '../../types/database';
import { toast } from 'sonner';
import { 
  Users, 
  UserPlus, 
  ShieldCheck, 
  Search, 
  Edit3, 
  Trash2, 
  X, 
  Mail, 
  User,
  Lock,
  Eye,
  EyeOff,
  Camera,
  Loader2,
  TrendingUp,
  UserCheck,
  Filter
} from 'lucide-react';

export const UsuariosModule: React.FC = () => {
  const { usuarios, guardarUsuario, eliminarUsuario } = useData();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('ALL');

  // Modal states for Create / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UsuarioSistema | null>(null);

  // Form fields
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [avatar, setAvatar] = useState('');
  const [rol, setRol] = useState<RolUsuario>('Asesor de Ventas');
  const [estado, setEstado] = useState<'Activo' | 'Inactivo'>('Activo');
  const [telefono, setTelefono] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Stats calculation
  const totalUsuarios = usuarios.length;
  const usuariosActivos = usuarios.filter(u => u.estado === 'Activo').length;
  const administradoresCount = usuarios.filter(u => u.rol === 'Administrador').length;
  const operacionesCount = usuarios.filter(u => u.rol !== 'Administrador').length;

  // Filtered users
  const filteredUsuarios = useMemo(() => {
    return usuarios.filter(u => {
      if (selectedRole !== 'ALL' && u.rol !== selectedRole) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchName = u.nombre.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        if (!matchName && !matchEmail) return false;
      }
      return true;
    });
  }, [usuarios, selectedRole, searchTerm]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Formato no válido', { description: 'Seleccione una imagen PNG, JPG o WEBP.' });
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast.error('Imagen demasiado pesada', { description: 'El tamaño máximo recomendado es de 2 MB.' });
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxSize = 256;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const compressedBase64 = canvas.toDataURL('image/jpeg', 0.85);
          setAvatar(compressedBase64);
          toast.success('Foto cargada correctamente');
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const handleOpenCreate = () => {
    setEditingUser(null);
    setNombre('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setAvatar('');
    setRol('Asesor de Ventas');
    setEstado('Activo');
    setTelefono('');
    setIsModalOpen(true);
  };

  const handleOpenEdit = (user: UsuarioSistema) => {
    setEditingUser(user);
    setNombre(user.nombre);
    setEmail(user.email);
    setPassword('');
    setShowPassword(false);
    setAvatar(user.avatar || '');
    setRol(user.rol);
    setEstado(user.estado);
    setTelefono(user.telefono || '');
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!nombre.trim() || !email.trim()) {
      toast.error('Campos obligatorios incompletos', {
        description: 'El nombre y el correo institucional son obligatorios.'
      });
      return;
    }

    if (!editingUser && !password.trim()) {
      toast.error('Contraseña requerida', {
        description: 'Ingrese una contraseña inicial para el nuevo colaborador.'
      });
      return;
    }

    setIsSaving(true);
    try {
      const userToSave: UsuarioSistema = {
        id: editingUser ? editingUser.id : `usr_${Date.now()}`,
        nombre: nombre.trim(),
        email: email.trim().toLowerCase(),
        password: password.trim() ? password.trim() : editingUser?.password,
        rol,
        estado,
        telefono: telefono.trim() || undefined,
        ultimo_acceso: editingUser ? editingUser.ultimo_acceso : 'Nunca',
        avatar: avatar.trim() || editingUser?.avatar || undefined
      };

      await guardarUsuario(userToSave);
      toast.success(editingUser ? 'Usuario actualizado en la nube' : 'Nuevo usuario guardado en Supabase');
      setIsModalOpen(false);
    } catch {
      toast.error('Error al guardar usuario en la base de datos');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (id: string, nombre: string) => {
    if (confirm(`¿Está seguro de eliminar el acceso para ${nombre}?`)) {
      await eliminarUsuario(id);
      toast.info(`Usuario ${nombre} eliminado del sistema`);
    }
  };

  const getRoleBadge = (r: RolUsuario) => {
    switch (r) {
      case 'Administrador':
        return (
          <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-100/70 text-amber-700 border border-amber-300/60 shadow-xs inline-flex items-center justify-center">
            ADMINISTRADOR
          </span>
        );
      case 'Cobranzas / Caja':
        return (
          <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-purple-100/70 text-purple-700 border border-purple-300/60 shadow-xs inline-flex items-center justify-center">
            COBRANZAS
          </span>
        );
      case 'Asesor de Ventas':
        return (
          <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-blue-100/70 text-blue-700 border border-blue-300/60 shadow-xs inline-flex items-center justify-center">
            ASESOR
          </span>
        );
      default:
        return (
          <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-slate-100 text-slate-700 border border-slate-300/60 shadow-xs inline-flex items-center justify-center">
            {r}
          </span>
        );
    }
  };

  const getEstadoBadge = (est: 'Activo' | 'Inactivo') => {
    if (est === 'Activo') {
      return (
        <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-emerald-100/70 text-emerald-700 border border-emerald-300/60 shadow-xs inline-flex items-center justify-center">
          ACTIVO
        </span>
      );
    }
    return (
      <span className="px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-slate-100 text-slate-500 border border-slate-300/60 shadow-xs inline-flex items-center justify-center">
        INACTIVO
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Banner - Exact styling from reference */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
            Panel de Administración de Usuarios
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            Supervisa todos los usuarios registrados, sus roles, última conexión y nivel de actividad en el sistema.
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 active:scale-[0.98] text-white font-semibold text-xs rounded-xl shadow-md shadow-emerald-600/25 hover:shadow-lg hover:shadow-emerald-600/35 transition-all duration-200 flex items-center gap-2 cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          <span>Invitar / Crear Usuario</span>
        </button>
      </div>

      {/* 4 Stat Cards - Defined contour & deep soft elevation with pastel squircle icons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Usuarios */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 hover:border-slate-300 transition-all duration-300 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-500 flex items-center justify-center shrink-0 border border-blue-200/70 shadow-2xs">
            <Users className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Total Usuarios
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {totalUsuarios}
            </p>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
              <TrendingUp className="w-3 h-3" />
              <span>Registrados en el sistema</span>
            </div>
          </div>
        </div>

        {/* Card 2: Usuarios Activos */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 hover:border-slate-300 transition-all duration-300 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-500 flex items-center justify-center shrink-0 border border-emerald-200/70 shadow-2xs">
            <UserCheck className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Usuarios Activos
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {usuariosActivos}
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              Últimos 7 días
            </p>
          </div>
        </div>

        {/* Card 3: Administradores */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 hover:border-slate-300 transition-all duration-300 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-purple-50 text-purple-500 flex items-center justify-center shrink-0 border border-purple-200/70 shadow-2xs">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Administradores
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {administradoresCount}
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              Control y finanzas total
            </p>
          </div>
        </div>

        {/* Card 4: Operaciones / Asesores */}
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-[0_10px_25px_-3px_rgba(15,23,42,0.08),0_4px_6px_-2px_rgba(15,23,42,0.04)] hover:shadow-[0_20px_35px_-4px_rgba(15,23,42,0.12),0_8px_12px_-2px_rgba(15,23,42,0.06)] hover:-translate-y-1 hover:border-slate-300 transition-all duration-300 flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-500 flex items-center justify-center shrink-0 border border-amber-200/70 shadow-2xs">
            <Lock className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <span className="text-xs font-semibold text-slate-500 tracking-tight block">
              Asesores &amp; Cobranzas
            </span>
            <p className="text-3xl font-extrabold text-slate-900 tracking-tight my-0.5">
              {operacionesCount}
            </p>
            <p className="text-[11px] font-medium text-slate-400">
              Operación comercial activa
            </p>
          </div>
        </div>
      </div>

      {/* Main Table Container Card - Rounded 3xl with visible border & deep shadow */}
      <div className="bg-white rounded-3xl border border-slate-200 shadow-[0_12px_30px_-4px_rgba(15,23,42,0.08),0_4px_10px_-2px_rgba(15,23,42,0.04)] overflow-hidden p-6">
        {/* Container Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">
              Usuarios Registrados
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 font-medium">
              Listado general y configuración de permisos de colaboradores
            </p>
          </div>

          {/* Search and Filters */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filtrar por nombre, usuario o email..."
                className="pl-9 pr-3.5 py-2 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200/80 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all w-64 shadow-2xs"
              />
            </div>

            <div className="relative">
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value)}
                className="appearance-none pl-3 pr-8 py-2 bg-slate-50 hover:bg-white focus:bg-white border border-slate-200/80 rounded-xl text-slate-700 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer shadow-2xs transition-all"
              >
                <option value="ALL">Todos los Roles ({usuarios.length})</option>
                <option value="Administrador">Administradores</option>
                <option value="Cobranzas / Caja">Cobranzas / Caja</option>
                <option value="Asesor de Ventas">Asesores de Ventas</option>
              </select>
              <Filter className="w-3 h-3 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Users Table */}
        <div className="overflow-x-auto pt-2">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-slate-400 text-[11px] font-bold uppercase tracking-wider border-b border-slate-100">
                <th className="py-4 px-3">Usuario</th>
                <th className="py-4 px-3 text-center">Rol</th>
                <th className="py-4 px-3 text-center">Estado</th>
                <th className="py-4 px-3 text-center">Fecha Registro</th>
                <th className="py-4 px-3 text-center">Última Conexión</th>
                <th className="py-4 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100/80 text-slate-700">
              {filteredUsuarios.map((u) => {
                const username = u.email ? u.email.split('@')[0] : u.nombre.toLowerCase().replace(/\s+/g, '');
                return (
                  <tr key={u.id} className="hover:bg-slate-50/70 transition-colors group">
                    <td className="py-4 px-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-slate-100 ring-2 ring-slate-100 overflow-hidden flex items-center justify-center font-bold text-slate-700 shrink-0 shadow-2xs">
                          {u.avatar ? (
                            <img src={u.avatar} alt={u.nombre} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-xs text-slate-600 uppercase">
                              {u.nombre.slice(0, 2)}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 block text-sm tracking-tight truncate">
                            {u.nombre}
                          </span>
                          <span className="text-xs text-slate-400 font-medium truncate block">
                            @{username} • {u.email}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-3 text-center whitespace-nowrap">
                      {getRoleBadge(u.rol)}
                    </td>

                    <td className="py-4 px-3 text-center whitespace-nowrap">
                      {getEstadoBadge(u.estado)}
                    </td>

                    <td className="py-4 px-3 text-center text-slate-600 font-medium whitespace-nowrap">
                      12 oct 2026
                    </td>

                    <td className="py-4 px-3 text-center whitespace-nowrap">
                      <div className="text-xs font-semibold text-slate-800">
                        {u.ultimo_acceso || 'Nunca'}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {u.telefono || 'Sin teléfono'}
                      </div>
                    </td>

                    <td className="py-4 px-3 text-center whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handleOpenEdit(u)}
                          title="Editar colaborador"
                          className="w-8 h-8 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 shadow-xs active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleOpenEdit(u)}
                          title="Seguridad y permisos"
                          className="w-8 h-8 rounded-xl border border-slate-200/80 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 shadow-xs active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                        </button>
                        <button
                          onClick={() => handleDelete(u.id, u.nombre)}
                          title="Eliminar usuario"
                          className="w-8 h-8 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-500 hover:text-rose-600 shadow-xs active:scale-95 transition-all flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredUsuarios.length === 0 && (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-400">
                    <Users className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                    <p className="text-xs font-medium">No se encontraron usuarios con los filtros aplicados</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Crear / Editar Usuario - Modern Rounded Style */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="relative w-full max-w-md bg-white border border-slate-100 rounded-3xl shadow-2xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
              <div className="flex items-center gap-2.5 text-slate-900 font-bold text-base">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <span>{editingUser ? 'Editar Colaborador' : 'Registrar Colaborador'}</span>
              </div>

              <button
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 flex items-center justify-center text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              {/* Profile Photo / Avatar Upload */}
              <div className="flex items-center gap-4 p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl">
                <div className="relative group w-14 h-14 rounded-2xl bg-white border border-slate-200 flex items-center justify-center overflow-hidden flex-shrink-0 shadow-2xs">
                  {avatar ? (
                    <img src={avatar} alt="Avatar" className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-6 h-6 text-slate-400" />
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Cambiar foto de perfil"
                    className="absolute inset-0 bg-slate-900/60 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-800 text-xs">Foto del Colaborador</span>
                    {avatar && (
                      <span className="text-[10px] px-2 py-0.5 bg-emerald-100 text-emerald-700 rounded-full font-bold">Cargada</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    PNG, JPG o WEBP (máx. 2MB)
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1 bg-white hover:bg-slate-100 border border-slate-200/80 rounded-lg text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                    >
                      <Camera className="w-3 h-3 text-slate-500" />
                      <span>{avatar ? 'Cambiar foto' : 'Subir foto'}</span>
                    </button>
                    {avatar && (
                      <button
                        type="button"
                        onClick={() => setAvatar('')}
                        className="px-2 py-1 text-[11px] text-rose-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer transition-colors font-medium"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handlePhotoUpload}
                    accept="image/*"
                    className="hidden"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold text-[11px]">
                  Nombre Completo <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: Lic. Martín Vizcarra R."
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                  required
                />
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold text-[11px]">
                  Correo Electrónico (Login) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ejemplo@ecosol.pe"
                    className="w-full pl-9 pr-3.5 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                    required
                  />
                </div>
              </div>

              {/* Password field with show/hide toggle */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-slate-700 font-semibold text-[11px]">
                    Contraseña de Acceso {!editingUser && <span className="text-rose-500">*</span>}
                  </label>
                  {editingUser && (
                    <span className="text-[10px] text-slate-400 font-medium">
                      (Dejar en blanco para conservar actual)
                    </span>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editingUser ? '••••••••' : 'Ej: Ecosol2026!'}
                    className="w-full pl-9 pr-9 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                    required={!editingUser}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    tabIndex={-1}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 mb-1 font-semibold text-[11px]">
                    Rol en el Sistema
                  </label>
                  <select
                    value={rol}
                    onChange={(e) => setRol(e.target.value as RolUsuario)}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer transition-all"
                  >
                    <option value="Administrador">Administrador</option>
                    <option value="Cobranzas / Caja">Cobranzas / Caja</option>
                    <option value="Asesor de Ventas">Asesor de Ventas</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 mb-1 font-semibold text-[11px]">
                    Estado de la Cuenta
                  </label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value as 'Activo' | 'Inactivo')}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 cursor-pointer transition-all"
                  >
                    <option value="Activo">Activo</option>
                    <option value="Inactivo">Inactivo</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 mb-1 font-semibold text-[11px]">
                  Teléfono de Contacto
                </label>
                <input
                  type="text"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Ej: 987654321"
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200/80 rounded-xl text-slate-800 placeholder-slate-400 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                />
              </div>

              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="px-4 py-2 bg-white hover:bg-slate-50 text-slate-700 rounded-xl border border-slate-200 text-xs font-semibold cursor-pointer transition-colors shadow-2xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingUser ? 'Guardar Cambios' : 'Registrar Colaborador'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
