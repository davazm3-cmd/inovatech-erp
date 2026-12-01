// Identidades SINTÉTICAS del entorno local erp. Fuente única para el realm de Keycloak (dev/erp/preparar.mjs) y
// para la semilla de PostgreSQL. Los nombres son de ensayo: no son personas reales ni roles productivos aprobados.
// La autoridad efectiva sale de la base (roles y concesiones sembrados); nunca del nombre de usuario ni del realm.
export const PASSWORD_SINTETICA = 'Sintetico-local-123!';

// Las cuatro primeras existen desde el primer incremento (mismos subject en todos los perfiles).
export const IDENTIDADES = Object.freeze([
  {username: 'dentista-a', subject: '11111111-1111-4111-8111-111111111111', nombre: 'Dentista A', apellido: 'SINTÉTICO', legado: true},
  {username: 'dentista-b', subject: '22222222-2222-4222-8222-222222222222', nombre: 'Dentista B', apellido: 'SINTÉTICO', legado: true},
  {username: 'capturista', subject: '33333333-3333-4333-8333-333333333333', nombre: 'Capturista', apellido: 'SINTÉTICO', legado: true},
  {username: 'sin-vinculo', subject: '44444444-4444-4444-8444-444444444444', nombre: 'Sin vínculo', apellido: 'SINTÉTICO', legado: true},
  // Personal del laboratorio (perfil erp). user_id fijo para que la semilla sea reproducible.
  {username: 'admin-lab', subject: '55555555-5555-4555-8555-555555555501', userId: 'a0000000-0000-4000-8000-000000000001', nombre: 'Ana', apellido: 'García · Admin SINTÉTICA', rol: 'administracion'},
  {username: 'coordinador', subject: '55555555-5555-4555-8555-555555555502', userId: 'a0000000-0000-4000-8000-000000000002', nombre: 'Luis', apellido: 'Torres · Coordinación SINTÉTICO', rol: 'coordinacion'},
  {username: 'tecnico', subject: '55555555-5555-4555-8555-555555555503', userId: 'a0000000-0000-4000-8000-000000000003', nombre: 'Jorge', apellido: 'Rivas · Técnico SINTÉTICO', rol: 'tecnico'},
  {username: 'calidad', subject: '55555555-5555-4555-8555-555555555504', userId: 'a0000000-0000-4000-8000-000000000004', nombre: 'Carlos', apellido: 'Díaz · Calidad SINTÉTICO', rol: 'calidad'},
  {username: 'almacen', subject: '55555555-5555-4555-8555-555555555505', userId: 'a0000000-0000-4000-8000-000000000005', nombre: 'Rosa', apellido: 'Méndez · Almacén SINTÉTICA', rol: 'almacen'},
  {username: 'logistica', subject: '55555555-5555-4555-8555-555555555506', userId: 'a0000000-0000-4000-8000-000000000006', nombre: 'Jorge', apellido: 'Mora · Logística SINTÉTICO', rol: 'logistica'},
  {username: 'finanzas', subject: '55555555-5555-4555-8555-555555555507', userId: 'a0000000-0000-4000-8000-000000000007', nombre: 'Marta', apellido: 'Ruiz · Finanzas SINTÉTICA', rol: 'finanzas'},
  {username: 'direccion', subject: '55555555-5555-4555-8555-555555555508', userId: 'a0000000-0000-4000-8000-000000000008', nombre: 'Sofía', apellido: 'Lima · Dirección SINTÉTICA', rol: 'direccion'},
  {username: 'recepcion', subject: '55555555-5555-4555-8555-555555555509', userId: 'a0000000-0000-4000-8000-000000000009', nombre: 'Paola', apellido: 'Ríos · Recepción SINTÉTICA', rol: 'recepcion'},
  // LOG-03: cuenta de mensajero (rol «Mensajero»); la semilla 010 la liga al personal MEN-02.
  {username: 'mensajero', subject: '55555555-5555-4555-8555-555555555512', userId: 'a0000000-0000-4000-8000-000000000012', nombre: 'Raúl', apellido: 'Pacheco · Mensajero SINTÉTICO', rol: 'mensajero'},
  // Usuarios del portal de una clínica (sin rol del laboratorio): dentista y personal de CL-01, para probar el chat por
  // orden y la Captura desde el lado de la clínica. 020_clientes.js les crea su contexto de portal.
  {username: 'dentista-clinica', subject: '55555555-5555-4555-8555-555555555510', userId: 'a0000000-0000-4000-8000-000000000010', nombre: 'María', apellido: 'Fernández · Dentista de clínica SINTÉTICA',
    portal: {cliente: 'CL-01', kind: 'clinic_dentist', dentista: 'DOC-01', permisos: ['orders.create', 'orders.read']}},
  {username: 'personal-clinica', subject: '55555555-5555-4555-8555-555555555511', userId: 'a0000000-0000-4000-8000-000000000011', nombre: 'Andrea', apellido: 'Vega · Personal de clínica SINTÉTICA',
    portal: {cliente: 'CL-01', kind: 'clinic_staff', dentista: null, permisos: ['orders.read']}},
]);
