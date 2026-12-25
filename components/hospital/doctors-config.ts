export type DoctorGender = 'male' | 'female';
export type RoomCode = '101' | '102' | '103' | '201' | '202' | '203';

export interface HospitalDoctor {
  id: string;
  name: string;
  specialty: string;
  department: string;
  gender: DoctorGender;
  avatarUrl: string;
  roomCode: RoomCode;
  /** Department accent used on signage, nameplates and the minimap. */
  accent: string;
}

/** Fixed 3 male / 3 female split, matching the cutouts in /public/hospital/doctors. */
export const HOSPITAL_DOCTORS: readonly HospitalDoctor[] = [
  {
    id: 'doc-general',
    name: 'Dr. Rohan Kulkarni',
    specialty: 'General Physician',
    department: 'General Medicine',
    gender: 'male',
    avatarUrl: '/hospital/doctors/doc-general.png',
    roomCode: '101',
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
    accent: '#7c3aed',
  },
];

export const RECEPTIONIST_AVATAR_URL = '/hospital/receptionist.png';
