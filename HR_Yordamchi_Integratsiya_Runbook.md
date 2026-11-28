# HR Yordamchi ↔ Kamol Project School — ish rejasi

> Maqsad: Postman AI orqali HR API'ni tekshirish, keyin Cursor orqali Kamol Project School'ga xavfsiz integratsiya qilish. ChatGPT'ni har qadamda ishlatish shart emas — shu hujjat bo'yicha Postman AI va Cursor bilan davom et.

## 0. Qisqacha: kim nima qiladi?

| Vosita | Vazifasi |
|---|---|
| **Postman AI** | Collection'larni tekshiradi, requestlarni sozlaydi, test API chaqiruvlarini bajarishda yordam beradi, haqiqiy response'larni tahlil qiladi. |
| **Cursor** | Kamol Project School kodini o'rganadi, integratsiya modulini yozadi, migration va testlarni bajaradi. |
| **Sen** | Login/parolni xavfsiz kiritasan, to'g'ri maktab/role/branch qiymatlarini tasdiqlaysan, test natijalarini ko'rasan va production'ga chiqarishga ruxsat berasan. |

**Ish tartibi:** Postman'da API faktlarini aniqlash → Cursor'da kodni tayyorlash → test muhitida tekshirish → ruxsat bilan production.

---

## 1. Tasdiqlangan boshlang'ich ma'lumotlar

### Kamol Project School

- Frontend: React 19 + Vite.
- Backend: Cloudflare Worker (`worker/index.js`).
- Database: Cloudflare D1 (SQLite).
- File storage: Cloudflare R2 (`kamol-files`).
- Student yaratish: `Students.jsx` → `addStudent()` → `POST /api/students` → `handleStudentRecords()` → D1.
- Mavjud davomat: `attendance` jadvali; `student_id`, `group_id`, `date`, `status`, `source`, `checked_in_at`, `late_minutes`.
- Hozirgi `attendance.source` cheklovi `manual | face`; `hr` qiymati qo'shish uchun migration kerak bo'lishi mumkin.
- Hozirgi Face/Hikvision oqimini buzmaslik kerak.
- Cron mavjud: `wrangler.toml` ichida `* * * * *`.
- Mavjud Face rasm mexanizmi R2'ga JPEG saqlaydi (`student_faces`); hozirgi kodda front/left/right burchaklari bo'lishi mumkin. HR'ga faqat maktab belgilagan bitta rasm yuboriladi.

### HR Yordamchi

- Tasdiqlangan Base URL: `https://api.hyordamchi.uz`
- Login: `POST /api/auth/login`
- Login body: `employee_login`, `employee_password`.
- HR request headerlari: `Authorization: <JWT>` (**Bearer prefiksisiz**, hozirgi sinovda shunday ishlagan) va `utc: +05:00`.
- Monitoring: `POST /api/monitoring/filter?page=...&limit=...`.
- Monitoring response'da ko'rilgan fieldlar: `attendance_id`, `attendance_time`, `attendance_type`, `employee.employee_id`.
- Pagination response'da: `total_page`, `current_page`, `data[]`.
- Monitoring turlari: `checkIn`, `checkOut`.
- Employee va file upload endpointlari Collection'da bor, lekin create/upload response'lari hali to'liq tasdiqlanmagan.

### Domen bo'yicha MUHIM ogohlantirish

Rasmiy berilgan Base URL — `https://api.hyordamchi.uz`. Oldingi sinov yozuvida ayrim DNS resolverlarda `api.hryordamchi.uz` ham uchragan. **O'zingcha boshqa domenga o'tma.** `api.hyordamchi.uz` Postman va Cloudflare Worker muhitidan ishlashini tekshir. Ishlamasa, HR administratoridan DNS/SSL tasdig'ini ol.

---

## 2. Xavfsizlik qoidalari — bularni buzma

1. Haqiqiy login, parol, JWT, API token yoki secret'ni ChatGPT, Postman AI yoki Cursor prompt matniga yozma.
2. Login/parolni Postman Environment'dagi **sensitive/secret** variable'larga o'zing kirit. JWT ham secret bo'lsin.
3. Cloudflare Worker'da login/parol `wrangler secret` orqali saqlansin. Kodga, Git'ga yoki `.env.example` ichiga haqiqiy qiymat yozilmasin.
4. API response screenshot yuborilsa, token, ism, telefon, rasm URL va boshqa shaxsiy ma'lumotlarni berkit.
5. Avval test employee va test rasm bilan ishlagin. Haqiqiy o'quvchilarning, ayniqsa voyaga yetmaganlarning yuzi/biometrik ma'lumotini faqat maktabning tegishli ruxsati va ota-ona/qonuniy vakil roziligi bo'lsa qayta ishlang.
6. Production ma'lumotlarini o'zgartiradigan requestlarni test bosqichida yuborma.
7. AI'ga “hamma narsani avtomatik bajar” deb ruxsat bermagin. Har bir real API chaqiruv va production deploy oldidan natijani ko'r.

---

# 3. POSTMAN AI — API'ni tayyorlash va test qilish

## 3.1. Environment sozlash

Postman'da `HR Yordamchi Test` nomli alohida Environment yarat. Mavjud Eskiz `Production` environment'larini o'zgartirma.

Quyidagi variable nomlarini yarat:

| Variable | Qiymat |
|---|---|
| `DOMAIN` | `https://api.hyordamchi.uz` |
| `UTC` | `+05:00` |
| `HR_LOGIN` | O'zing olgan HR login — sensitive |
| `HR_PASSWORD` | O'zing olgan HR parol — sensitive |
| `TOKEN` | Dastlab bo'sh — login muvaffaqiyatidan keyin secret sifatida saqlanadi |

Collection request'laridagi `{{DOMAIN}}`, `{{UTC}}`, `{{TOKEN}}` mos variable'larga ulanganini tekshir. `json_web_token_0hup` kabi eski, bo'sh yoki boshqa maqsadli variable'ni `TOKEN` o'rniga avtomatik ishlatma.

### Postman AI prompt — Environment tekshirish

```text
HR Yordamchi Backend collection uchun alohida "HR Yordamchi Test" environment bilan ishlaymiz.

DOMAIN = https://api.hyordamchi.uz
UTC = +05:00
HR_LOGIN, HR_PASSWORD va TOKEN nomli sensitive variable'lar ishlatiladi. Ularning haqiqiy qiymatlarini ko'rsatma, javobda qaytarma va boshqa joyga ko'chirma.

Faqat collection va environment konfiguratsiyasini tekshir. Mavjud Eskiz Production environment'larini o'zgartirma. Hech qanday HTTP request yuborma.

Quyidagilarni tekshir:
- {{DOMAIN}}, {{UTC}}, {{TOKEN}} qaysi requestlarda ishlatiladi;
- Login request body HR_LOGIN va HR_PASSWORD variable'lariga xavfsiz ulanishi mumkinmi;
- Login'dan keyingi requestlarda Authorization raw JWT sifatida yuboriladimi (Bearer qo'shmasdan);
- Qaysi variable'lar yetishmayapti.

Faqat xulosa ber; secret qiymatlarni hech qachon chiqarma.
```

## 3.2. Login test

Collection'dagi `Auth → POST Login` requestni och.

- URL: `{{DOMAIN}}/api/auth/login`
- Header: `utc: {{UTC}}`
- Body'dagi eski `ZakiyDev` namunasini o'zingning `HR_LOGIN` va `HR_PASSWORD` variable'laring bilan almashtir.
- `Send` bosishdan oldin URL va active Environment'ni tekshir.
- Faqat o'zingga berilgan hisobdan foydalan.

### Postman AI prompt — login requestni tekshirish

```text
HR Yordamchi login requestini tekshir.

Kutilayotgan URL: {{DOMAIN}}/api/auth/login
Method: POST
Header: utc: {{UTC}}
Body: employee_login = {{HR_LOGIN}}, employee_password = {{HR_PASSWORD}}

Haqiqiy secret qiymatlarni javobda ko'rsatma.
Requestni hozircha yuborma. Faqat URL, header, body mapping va active environment to'g'ri ekanini tekshir. Muammo bo'lsa, aniq ko'rsat.
```

So'ng requestni o'zing `Send` qil. Muvaffaqiyatli response'da token qaysi JSON field ichida kelganini tekshir. **Field nomini taxmin qilma.** Tokenni Postman Environment `TOKEN` variable'iga qo'lda, sensitive tarzda saqla. Tokenni console/log yoki chatga chiqarma.

### Postman AI prompt — tokenni avtomatik saqlash (faqat response field ko'ringandan keyin)

```text
Login response'ni tahlil qil. JWT qaysi aniq JSON path'da kelganini ko'rsat, lekin token qiymatini hech qachon chiqarma.

Agar response path aniq bo'lsa, POST Login request'ining Tests scriptiga shu aniq path'dan tokenni HR Yordamchi Test environment'dagi TOKEN sensitive variable'iga saqlaydigan script taklif qil. Taxminiy path yozma. Avval menga scriptni ko'rsat; men tasdiqlamagunimcha qo'llama.
```

## 3.3. Reference UUID'larni olish

Postman Collection'dagi mavjud requestlardan foydalanib quyidagilarni tekshir:

- Branches — maktab filiali;
- Departments — kerakli bo'lim;
- Roles — o'quvchi uchun mos role;
- Workshifts — kerakli smena/jadval;
- Address endpoints — region, district, street (faqat create API talab qilsa).

### Postman AI prompt — UUID'larni topish

```text
HR Yordamchi Backend collection ichida mavjud Branches, Departments, Roles, Workshifts va Address GET requestlarini top.

Har biri uchun aniq request nomi, method, path va pagination bor-yo'qligini ko'rsat. Hozircha request yuborma.

Keyin men test account bilan mavjud qiymatlarni olaman. Natijada ID, nomi va qaysi maydonga qo'yilishi kerakligini jadval qil. O'quvchilar uchun mos role yoki branchni o'zing tanlama — HR admin tasdiqlashi kerak.
```

Keyin kerakli GET requestlarni test account bilan chaqir. Qaytgan UUID'larni nomi bilan birga alohida xavfsiz qayd et. Maktabga mos `role`, `branch`, `department`, `workshift`ni HR/Fayzulloh aka bilan tasdiqla. UUID'larni taxmin qilma.

## 3.4. Employee yaratish va rasm yuklash — testdan oldin tekshir

Collection'da mavjud endpointlar:

- `POST /api/services/upload-access`
- `POST /api/files/upload/presigned-access/{presigned_uuid}`
- `POST /api/employees/create`
- kerak bo'lsa `GET /api/employees/by-id/{uuid}`

Rasm upload yo'li ikki bosqichli ko'rinadi: avval upload access olish, keyin multipart `file` bilan yuklash. Lekin response ichidagi presigned UUID va file UUID field nomlari hali tasdiqlanishi kerak.

### Postman AI prompt — upload va create schema

```text
HR Yordamchi Backend va S3 collection'dagi quyidagi requestlarni yonma-yon tahlil qil:
1) POST /api/services/upload-access
2) POST /api/files/upload/presigned-access/{presigned_uuid}
3) POST /api/employees/create

Request body, header, form-data field nomi va requestlar o'rtasidagi bog'lanishni ko'rsat. Collection'da response example yo'q joylarni aniq "noma'lum" deb belgila.

Haqiqiy API request yuborma. Hech qanday UUID, response field yoki majburiy qiymatni taxmin qilib yozma. Qaysi qiymatlarni HR admin tasdiqlashi kerakligini alohida ro'yxat qil.
```

**Test yaratishdan oldin** HR admin quyidagilarni tasdiqlashi kerak:

- O'quvchini HR'da qaysi role bilan saqlash kerak.
- `branch_id`, `department_id`, `workshift_id` va kerak bo'lsa address UUID'lari.
- `employee_login` va `employee_password` o'quvchi uchun talab qilinadimi; talab qilinsa qanday siyosatda yaratiladi.
- `employee_birth_date`, `employee_gender`, `employee_father_name`, `employee_home_number` va boshqa maydonlar majburiymi; Kamol'da mavjud bo'lmagan qiymatlarni bo'sh qoldirishga API ruxsat beradimi.
- `employee_img` create paytida shartmi yoki keyin update qilish mumkinmi.
- Test employee yaratish uchun test muhit/belgilangan test branch bormi.

Kamol'da mavjud bo'lmagan birth date, gender yoki boshqa ma'lumotni uydirma qiymat bilan to'ldirma. API field majburiy desa, to'g'ri ma'lumot manbasi yoki HR'dan ruxsat so'ra.

## 3.5. Monitoring response — davomat test

Tasdiqlangan endpoint: `POST /api/monitoring/filter?page=...&limit=...`.

Request filterlarda `attendance_time_start`, `attendance_time_end`, `branch_id`, `employee_id`, `attendance_type` mavjud. Haqiqiy response'da quyidagi fieldlar kuzatilgan: `attendance_id`, `attendance_time`, `attendance_type`, `employee.employee_id`.

### Postman AI prompt — monitoringni tekshirish

```text
HR Yordamchi Monitoring API uchun faqat test account va test ma'lumotlar doirasida ishlaymiz.

POST /api/monitoring/filter requestini tekshir. Sana oralig'i, branch_id, employee_id, attendance_type va pagination qanday yuborilishini ko'rsat.

Haqiqiy response'da mavjud bo'lgan fieldlarni jadval qil: attendance_id, attendance_time, attendance_type, employee.employee_id va boshqa fieldlar. checkIn va checkOut uchun alohida namunani solishtir.

Token, telefon, ism va boshqa shaxsiy ma'lumotlarni javobda yashir. Field nomlarini taxmin qilma. Response'da ko'rinmagan narsani "noma'lum" deb yoz.

Rate limit, pagination va timezone bo'yicha API'dan tasdiqlanmagan xulosa chiqarmagin.
```

Monitoring response'dan checkIn va checkOut misollarini saqlab ol (shaxsiy ma'lumotlarni olib tashlab). HR'dan polling interval/rate limit va checkOut siyosatini so'ra.

---

# 4. CURSOR — Kamol Project School'ga integratsiya

Cursor'ga `.md` faylni project root'ga qo'yib, shu hujjat bo'yicha ishlashni ayt. Postman'dan olingan **maxfiy bo'lmagan** response namunalarini `docs/hr-yordamchi/` ichida saqla. Token/parol/JWT yoki haqiqiy o'quvchi ma'lumotini faylga qo'shma.

## 4.1. Cursor prompt — avval kodni to'liq tekshirish

```text
Project root'dagi HR_Yordamchi_Integratsiya_Runbook.md hujjatini o'qi. HR API bo'yicha Postman'da tasdiqlangan response namunalarini docs/hr-yordamchi/ ichidan top. Agar topilmasa, response fieldlarini taxmin qilma.

Mavjud Kamol Project School kodini tekshir:
- worker/index.js va student create handler;
- student_faces va R2 image upload oqimi;
- worker/face-id.js va mavjud Hikvision flow;
- migrations/ va attendance jadvali;
- wrangler.toml cron;
- group_students va lessonsForGroups/jadval hisoblash logikasi.

Hozircha kodni o'zgartirma. Quyidagilarni aniq ko'rsat:
1. student create va rasm upload qayerda sodir bo'ladi;
2. bitta rasmni HR'ga yuborish uchun mavjud rasm qaysi R2 key'dan olinadi;
3. students jadvaliga hr_employee_id va sync status qo'shishning minimal yo'li;
4. attendance.source CHECK constraint'iga hr qo'shish kerakmi;
5. HR monitoring eventini mavjud attendance jadvaliga qo'shish qoidasi;
6. migration va cron o'zgarishlarining xavfi.

Mavjud UI, authentication, bot, manual attendance va Hikvision oqimini buzma. Tahlil va aniq file/line reference bilan reja ber; kod yozma.
```

## 4.2. Kodlashdan oldingi shartlar

Cursor kod yozishni boshlashidan oldin quyidagi ma'lumotlar tayyor bo'lishi kerak:

- [ ] `DOMAIN` Postman'da ishladi va Worker'dan ham DNS/SSL tekshirildi.
- [ ] HR login muvaffaqiyatli; token response path ma'lum.
- [ ] Branch, department, role, workshift UUID'lari HR tomonidan tasdiqlangan.
- [ ] O'quvchi profilini employee sifatida yaratish HR tomonidan tasdiqlangan.
- [ ] Create request uchun majburiy fieldlar va default siyosati ma'lum.
- [ ] File upload request/response fieldlari amalda tekshirilgan.
- [ ] `employee_id` qaytishi va uni student bilan bog'lash usuli ma'lum.
- [ ] Monitoring checkIn/checkOut response mapping ma'lum.
- [ ] Test employee va test rasm bilan sinov uchun ruxsat bor.

Agar shulardan biri yetishmasa, Cursor uni taxmin bilan to'ldirmasin — bloklovchi savol sifatida qaytarsin.

## 4.3. Cursor prompt — implementatsiya

Faqat yuqoridagi shartlar bajarilgandan keyin yubor:

```text
HR_Yordamchi_Integratsiya_Runbook.md va docs/hr-yordamchi/ ichidagi tasdiqlangan, maxfiy bo'lmagan API response namunalariga tayanib integratsiyani amalga oshir.

Talablar:

A) Student → HR
- Mavjud student create oqimini buzma.
- Student avval D1'ga saqlansin; HR xatosi student yaratishni rollback qilmasin.
- HR sync uchun ishonchli retry/outbox mexanizmi yarat; faqat waitUntil bilan yo'qolib ketishi mumkin bo'lgan ishga tayanib qolma.
- Maktab siyosatiga muvofiq faqat bitta ruxsat etilgan JPEG rasmni R2'dan o'qib HR upload flow orqali yubor.
- Upload response'dan tasdiqlangan file UUID'ni olib employee_img'ga map qil.
- HR employee create response'dan tasdiqlangan employee_id'ni students bilan bog'la.
- Takroriy ishga tushganda ikkinchi HR employee yaratma; hr_employee_id bo'lsa create o'rniga tasdiqlangan update/reconcile siyosatini qo'lla.
- Rasm hali tayyor bo'lmasa, holatni pending_photo/pending sifatida saqla; noto'g'ri rasm yoki soxta URL yuborma.

B) HR → Student attendance
- Mavjud cron uslubiga mos, alohida xatolik izolyatsiyasiga ega polling qo'sh.
- HR login tokenini xavfsiz boshqar; tokenni logga chiqarmagin. Token muddati/refresh noma'lum bo'lsa, 401'da qayta login qilishni ehtiyotkorlik bilan hal qil.
- Monitoring endpointni faqat tasdiqlangan filter va response fieldlari bilan chaqir.
- Pagination'ning barcha sahifalarini qayta ishlagin.
- attendance_id bo'yicha unique dedupe qil; poll cursor va qisqa overlap ishlat.
- employee.employee_id → students.hr_employee_id orqali studentni top.
- checkIn'ni mavjud guruh/jadval mantiqi bilan Kamol davomatiga aylantir.
- checkOut siyosati HR/maktab tomonidan tasdiqlanmagan bo'lsa, uni mavjud attendance'ga o'zingcha map qilma; raw ingest sifatida saqla yoki keyingi siyosatgacha kut.
- Manual attendance yozuvlarini ustidan yozma.
- HR eventlarini Hikvision face_events bilan aralashtirma.

C) Database va xavfsizlik
- Zarur minimal D1 migration yoz; avval mavjud migration uslubini va CHECK constraint'larni tekshir.
- HR ingest jadvalida attendance_id unique bo'lsin; raw JSON'dan token/PII ni logga chiqarmagin.
- HR credentials faqat Cloudflare Worker secrets'da; DOMAIN/UTC va tasdiqlangan UUID'lar non-secret env vars'da.
- Secretlarni frontendga, D1'ga yoki Git'ga yozma.
- Faqat kerakli fieldlarni HR'ga yubor; voyaga yetmaganlar surati/ma'lumotlari faqat tegishli ruxsat bilan qayta ishlansin.

D) Test
- Unit test: mapping, phone normalization, name parsing, dedupe, pagination, date/time conversion.
- Integration test: mock/fake HR response bilan; production HR'ga ruxsatsiz test request yuborma.
- Test: HR 401/400/timeout/DNS fail, duplicate event, duplicate student, missing photo, manual attendance conflict.
- Mavjud student create, manual attendance, bot, Hikvision va boshqa funksiyalar regressiya qilmasin.

Avval implementatsiya rejasini va migration diff'ini ko'rsat. Keyin kichik bosqichlarda o'zgartir. Har bosqich oxirida o'zgargan fayllar va test natijalarini yoz. API field yoki biznes qoidasida noma'lumlik chiqsa, taxmin qilma — to'xta va savol ber.
```

---

# 5. Integratsiya qanday ishlashi kerak?

```text
STUDENT YARATISH:
Kamol UI
  → Kamol Worker
  → D1 students/accounts/profiles
  → HR sync job (pending)
  → R2'dagi ruxsat etilgan bitta rasm tayyor bo'lishi
  → HR upload-access
  → HR file upload
  → HR employees/create
  → students.hr_employee_id + sync status

DAVOMAT:
Face ID qurilmasi
  → HR Yordamchi monitoring
  → Kamol Worker cron polling
  → HR attendance_id bo'yicha dedupe
  → employee_id → students.hr_employee_id
  → Kamol group + lesson jadvali logikasi
  → D1 attendance (source = hr, agar migration tasdiqlansa)
```

---

# 6. Muhim dizayn qarorlari

1. **Student avval Kamol'da saqlanadi.** HR vaqtincha ishlamasa ham maktabdagi student yozuvi yo'qolmaydi.
2. **HR employee ID mapping majburiy.** HR `employee_id` saqlanmasa, Monitoring eventini Kamol studentiga ishonchli bog'lab bo'lmaydi.
3. **Dedupe attendance_id bilan.** Har bir event qayta kelganda ikkinchi marta davomat yozilmasin.
4. **Manual attendance ustun.** Admin qo'lda belgilagan yozuvni HR polling o'zgartirmasin.
5. **checkOut alohida siyosat talab qiladi.** Hozirgi Kamol attendance modelida `checked_out_at` borligi tasdiqlanmagan; uni shunchaki yo'qotma yoki `checkIn` bilan tenglashtirma.
6. **Bitta rasm siyosati.** Mavjud Face capture uch burchakli bo'lsa, HR'ga qaysi bitta rasm yuborilishi aniq belgilanmaguncha avtomatik tanlama.
7. **Mavjud Hikvision oqimini o'chirma.** HR monitoring alohida manba sifatida qo'shiladi.
8. **Cron har daqiqada ishlaydi, ammo HR polling intervali rate limitga mos bo'lishi kerak.** HR tasdig'isiz ortiqcha so'rov yuborma.
9. **API domeni.** `api.hyordamchi.uz` ishlamasa, `api.hryordamchi.uz` ga o'zingcha o'tma; HR admin bilan aniqlashtir.

---

# 7. Yakuniy tekshiruv ro'yxati

## Postman

- [ ] Alohida test Environment yaratildi.
- [ ] DOMAIN va UTC sozlandi.
- [ ] Login request o'z HR hisobim bilan muvaffaqiyatli ishladi.
- [ ] JWT response path aniqlandi va secret variable'ga saqlandi.
- [ ] Branch/Department/Role/Workshift UUID'lari HR bilan tasdiqlandi.
- [ ] Test employee yaratish body va response tasdiqlandi.
- [ ] Upload access response va file UUID tasdiqlandi.
- [ ] Monitoring checkIn/checkOut response namunalari olindi.
- [ ] Pagination, timezone va rate limit aniqlashtirildi.

## Cursor / Kamol

- [ ] Mavjud kod va migrationlar qayta tekshirildi.
- [ ] HR modul alohida fayllarda yaratildi.
- [ ] D1 mapping va retry/outbox tayyor.
- [ ] Bitta rasm HR'ga yuboriladi.
- [ ] HR employee ID D1'da saqlanadi.
- [ ] Monitoring pagination + dedupe ishlaydi.
- [ ] CheckIn mavjud group/lesson qoidalari bilan map qilinadi.
- [ ] CheckOut siyosati tasdiqlangan.
- [ ] Manual attendance va Hikvision regressiya qilmagan.
- [ ] Secretlar faqat Worker secrets'da.
- [ ] Testlar o'tgan.
- [ ] Production deploy uchun alohida ruxsat berilgan.

**Production'ga chiqarishdan oldin:** test natijalari, migration, secret names, DNS/SSL va HR tomonidan tasdiqlangan business rules tekshirilsin.
