# HR Yordamchi API — hujjatlar

- `api-samples-redacted.json` — tokensiz, PII qisqartirilgan sinov namunalari.
- Rasmiy base URL: `https://api.hyordamchi.uz` (runbook).
- Integratsiya Worker'da `HR_SYNC_ENABLED=true` bo'lganda yoqiladi.

## Bloklovchi masalalar (HR admin)

1. `api.hyordamchi.uz` global DNS (Cloudflare Worker uchun).
2. `HR_DEFAULT_*` UUID lari maktab uchun.
3. `employees/create` va file upload javobidagi file UUID field nomi (upload testi).