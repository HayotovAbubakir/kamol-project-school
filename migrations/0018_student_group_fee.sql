-- O‘quvchining guruh bo‘yicha shaxsiy oyligi.
-- NULL = guruhning umumiy narxi; son = shu o‘quvchi uchun alohida narx.
ALTER TABLE group_students ADD COLUMN monthly_fee REAL;
