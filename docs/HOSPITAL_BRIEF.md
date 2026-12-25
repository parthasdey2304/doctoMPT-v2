# DoctoMPT `/hospital` 3D Architecture Brief

## Stack & Exact Versions (`package.json`, Bun `1.4.4`)
- `next`: `16.4.6` (App Router, Turbopack)
- `react` / `react-dom`: `19.3.0`
- `three`: `^0.188.0` / `@types/three`: `^0.188.0`
- `lucide-react`: `^1.74.0`
- `tailwindcss`: `4.3.3` / `typescript`: `^5`
- Use `bunx tsc --noEmit` to typecheck. NEVER use `npm`, `npx`, or `yarn`.

## Verified Assets in `public/hospital/`
### Transparent RGBA PNG Cutouts (waist-up front-facing Indian staff)
- `/hospital/receptionist.png` (Indian female receptionist, teal-white blazer)
- `/hospital/doctors/doc-general.png` (Indian male, General Medicine)
- `/hospital/doctors/doc-pediatrics.png` (Indian female, Pediatrics)
- `/hospital/doctors/doc-gynecology.png` (Indian female, Gynecology)
- `/hospital/doctors/doc-cardiology.png` (Indian male, Cardiology)
- `/hospital/doctors/doc-orthopedics.png` (Indian male, Orthopedics)
- `/hospital/doctors/doc-neurology.png` (Indian female, Neurology)

### Architectural References (read for spatial/lighting direction)
- `public/hospital/refs/ref-american-entrance.png`
- `public/hospital/refs/ref-american-lobby.png`

### Seamless Tileable PBR Textures (1024x1024 JPG)
- `/hospital/textures/floor-terrazzo.jpg` (polished light-gray ivory terrazzo)
- `/hospital/textures/wall-panel.jpg` (matte off-white medical wall panels)
- `/hospital/textures/wood-accent.jpg` (warm American oak vertical slats)

## Pre-Built Gemini 4 Live Consultation Modal (DO NOT REBUILD)
Import from `@/components/hospital/HospitalLiveConsultationModal`:
```ts
export interface HospitalConsultationProps {
  doctor: {
    id: string;
    name: string;
    specialty: string;
    department: string;
    gender: 'male' | 'female';
    avatarUrl: string;
    roomCode: string;
  };
  patientIntake: {
    name: string;
    age?: string;
    symptoms: string;
    notes?: string;
  };
  onClose: () => void;
}
```
- Voice lock is enforced inside the modal: `male` -> `Charon`, `female` -> `Aoede`.
- Auto-connects Gemini 4 Live audio + webcam vision + Firebase save on open; cleans up mic/camera on `onClose`.

## Doctor & Department Schema (`components/hospital/doctors-config.ts`)
Keep EXACT 3 Male / 3 Female split matching the transparent cutouts:
| Room | Department | Doctor Name | Gender | Avatar URL | Accent |
| --- | --- | --- | --- | --- | --- |
| `101` | `General Medicine` | `Dr. Rohan Kulkarni` | `male` | `/hospital/doctors/doc-general.png` | `#0d9488` |
| `102` | `Pediatrics` | `Dr. Ananya Nair` | `female` | `/hospital/doctors/doc-pediatrics.png` | `#0284c7` |
| `103` | `Gynecology` | `Dr. Kavita Iyer` | `female` | `/hospital/doctors/doc-gynecology.png` | `#db2777` |
| `201` | `Cardiology` | `Dr. Arjun Mehta` | `male` | `/hospital/doctors/doc-cardiology.png` | `#dc2626` |
| `202` | `Orthopedics` | `Dr. Vikram Rao` | `male` | `/hospital/doctors/doc-orthopedics.png` | `#ea580c` |
| `203` | `Neurology` | `Dr. Meera Deshmukh` | `female` | `/hospital/doctors/doc-neurology.png` | `#7c3aed` |

## World Coordinate System (Meters, `Y = 0` Floor, `Y = 1.65` Eye Height)
- `+Z` is South (exterior entrance side); `-Z` is North (interior specialist hub); `-X` is West (Rooms 101–103); `+X` is East (Rooms 201–203).
- **Exterior Entry Plaza:** `X: [-16, 16]`, `Z: [15.2, 28]`
  - Initial exterior camera: `(0, 1.65, 22.8)` looking at `(0, 1.6, 8)` (straight through dual glass doors into lit atrium & reception).
- **Glass Facade Wall:** `Z = 15.0`, height `4.8m`, central motorized opening `X: [-2.4, 2.4]`, height `3.0m`.
  - Dual sliding leaves: `leftLeaf` (`X: [-2.4, 0]`, slides to `-X`), `rightLeaf` (`X: [0, 2.4]`, slides to `+X`), overhead aluminum drive rail/motor box at `Y = 3.05..3.55`, motion sensor bar + glowing status LED (green when open/triggered).
- **Main Atrium / Lobby:** `X: [-15, 15]`, `Z: [2, 15]`, ceiling `Y = 4.8`.
  - Curved white-and-oak Reception Desk centered at `(0, 0, 7.2)` (width `5.2m`, depth `1.3m`, height `1.05m`).
  - Indian Receptionist cutout behind desk at `(0, 0, 6.2)` facing `+Z`.
  - Player arrival point after clicking glass doors: `(0, 1.65, 10.1)` facing `(0, 1.5, 6.2)`.
  - Warm oak vertical slat accent wall behind reception at `X: [-3.4, 3.4]`, `Z = 4.2` (leaving wide `>= 3.5m` open walkways on both left and right into the corridors!).
  - Seating lounges & indoor planters placed along `X: [-11.5, -8.5]` and `X: [8.5, 11.5]`, `Z: [9, 13.5]`.
- **Central Corridor Spine:** `X: [-6, 6]`, `Z: [-14, 2]` (leads north past Reception to all 6 rooms cleanly).
- **West Wing — 3 Glass-Walled Specialist Rooms (`X: [-14.5, -6.5]`, front glass wall at `X = -6.5`, door centered per room):**
  - `101` General Medicine: `Z: [-2.0, 2.8]`, center `(-10.5, 0, 0.4)`, door at `(-6.5, 0, 0.4)` facing `+X`.
  - `102` Pediatrics: `Z: [-7.6, -2.8]`, center `(-10.5, 0, -5.2)`, door at `(-6.5, 0, -5.2)` facing `+X`.
  - `103` Gynecology: `Z: [-13.2, -8.4]`, center `(-10.5, 0, -10.8)`, door at `(-6.5, 0, -10.8)` facing `+X`.
- **East Wing — 3 Glass-Walled Specialist Rooms (`X: [6.5, 14.5]`, front glass wall at `X = 6.5`, door centered per room):**
  - `201` Cardiology: `Z: [-2.0, 2.8]`, center `(10.5, 0, 0.4)`, door at `(6.5, 0, 0.4)` facing `-X`.
  - `202` Orthopedics: `Z: [-7.6, -2.8]`, center `(10.5, 0, -5.2)`, door at `(6.5, 0, -5.2)` facing `-X`.
  - `203` Neurology: `Z: [-13.2, -8.4]`, center `(10.5, 0, -10.8)`, door at `(6.5, 0, -10.8)` facing `-X`.
- Inside each room: consultation desk facing the room door, doctor PNG cutout seated/standing behind desk, visitor chair in front of desk, slim monitor on desk, simple exam couch along far wall, subtle overhead LED panel, crisp canvas-textured glass-door nameplate + overhead corridor hanging signs.
- North end wall at `Z = -14.2`, West outer wall at `X = -15.0`, East outer wall at `X = 15.0`. Keep `>= 0.02m` offsets on floor rugs/path chevrons (`Y = 0.02..0.04`) to prevent Z-fighting.

## Strict Rules for Claude Runs
- Do NOT read `app/live-doctor/page.tsx`, `hooks/`, `backend/`, `app/old-doctor/`, `app/records/`, or `graphify-out/`.
- Keep every module under 400 lines under `components/hospital/`.
- Do NOT use `console.log`.
- Dispose all Three.js geometries, materials, textures, and event listeners on unmount.
- Target smooth 60 FPS on mid-range Windows laptop (HemisphereLight + soft DirectionalLight + capped DPR `<= 1.75` + modest shadow map).
- Strictly first-person view (NO third-person player mesh).
- Disable WASD/Arrow movement whenever an input/modal is open or focused.
