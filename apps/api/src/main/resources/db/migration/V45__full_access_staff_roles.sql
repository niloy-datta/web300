-- CEO, MD and IT are full-access designations: the API grants them every
-- permission an ADMIN holds. Other roles keep their scoped access.
ALTER TABLE staff_users DROP CONSTRAINT chk_staff_role;
ALTER TABLE staff_users ADD CONSTRAINT chk_staff_role
  CHECK (role IN ('ADMIN','CEO','MD','IT','MANAGEMENT','BD','SOURCING','LOGISTICS','FINANCE'));
