export type DoctorGender = 'male' | 'female';
export type RoomCode = '101' | '102' | '103' | '201' | '202' | '203' | '301' | '302' | '303';

export interface HospitalDoctor {
  id: string;
  name: string;
  specialty: string;
  department: string;
  gender: DoctorGender;
  avatarUrl: string;
  roomCode: RoomCode;
  floor: 0 | 1;
  /** Department accent used on signage, nameplates and the minimap. */
  accent: string;
}

/** Ground floor (3 male / 3 female) + First floor (Nutrition, Urology, Psychiatry). */
export const HOSPITAL_DOCTORS: readonly HospitalDoctor[] = [
  {
    id: 'doc-general',
    name: 'Dr. Rohan Kulkarni',
    specialty: 'General Physician',
    department: 'General Medicine',
    gender: 'male',
    avatarUrl: '/hospital/doctors/doc-general.png',
    roomCode: '101',
    floor: 0,
    accent: '#0d9488',
  },
  {
    id: 'doc-pediatrics',
    name: 'Dr. Ananya Nair',
    specialty: 'Pediatrician',
    department: 'Pediatrics',
    gender: 'female',
    avatarUrl: '/hospital/doctors/doc-pediatrics.png',
    roomCode: '102',
    floor: 0,
    accent: '#0284c7',
  },
  {
    id: 'doc-gynecology',
    name: 'Dr. Kavita Iyer',
    specialty: 'Gynecologist',
    department: 'Gynecology',
    gender: 'female',
    avatarUrl: '/hospital/doctors/doc-gynecology.png',
    roomCode: '103',
    floor: 0,
    accent: '#db2777',
  },
  {
    id: 'doc-cardiology',
    name: 'Dr. Arjun Mehta',
    specialty: 'Cardiologist',
    department: 'Cardiology',
    gender: 'male',
    avatarUrl: '/hospital/doctors/doc-cardiology.png',
    roomCode: '201',
    floor: 0,
    accent: '#dc2626',
  },
  {
    id: 'doc-orthopedics',
    name: 'Dr. Vikram Rao',
    specialty: 'Orthopedic Surgeon',
    department: 'Orthopedics',
    gender: 'male',
    avatarUrl: '/hospital/doctors/doc-orthopedics.png',
    roomCode: '202',
    floor: 0,
    accent: '#ea580c',
  },
  {
    id: 'doc-neurology',
    name: 'Dr. Meera Deshmukh',
    specialty: 'Neurologist',
    department: 'Neurology',
    gender: 'female',
    avatarUrl: '/hospital/doctors/doc-neurology.png',
    roomCode: '203',
    floor: 0,
    accent: '#7c3aed',
  },
  {
    id: 'doc-nutrition',
    name: 'Dr. Siddharth Verma',
    specialty: 'Nutritionist',
    department: 'Nutrition',
    gender: 'male',
    avatarUrl: '/hospital/doctors/doc-general.png',
    roomCode: '301',
    floor: 1,
    accent: '#16a34a',
  },
  {
    id: 'doc-urology',
    name: 'Dr. Nandini Kulkarni',
    specialty: 'Urologist',
    department: 'Urology',
    gender: 'female',
    avatarUrl: '/hospital/doctors/doc-gynecology.png',
    roomCode: '302',
    floor: 1,
    accent: '#0891b2',
  },
  {
    id: 'doc-psychiatry',
    name: 'Dr. Riya Sen',
    specialty: 'Psychiatrist',
    department: 'Psychiatry',
    gender: 'female',
    avatarUrl: '/hospital/doctors/doc-neurology.png',
    roomCode: '303',
    floor: 1,
    accent: '#6366f1',
  },
];

export const RECEPTIONIST_AVATAR_URL = '/hospital/receptionist.png';
