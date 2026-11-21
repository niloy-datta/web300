-- Removes every row created by seed-demo-data.sql and nothing else.
-- Demo rows are recognised by an id whose last group starts with "dedede".
-- Several history tables have immutability triggers, so this runs with
-- session_replication_role = replica (needs a superuser, e.g. the compose POSTGRES_USER).
-- Run: psql -v ON_ERROR_STOP=1 -f remove-demo-data.sql

BEGIN;
SET LOCAL session_replication_role = replica;

DELETE FROM audit_events                 WHERE id::text LIKE '%-dedede%';
DELETE FROM work_tasks                   WHERE id::text LIKE '%-dedede%';
DELETE FROM partner_freight_routes       WHERE id::text LIKE '%-dedede%';
DELETE FROM partner_capabilities         WHERE id::text LIKE '%-dedede%';
DELETE FROM partner_contacts             WHERE id::text LIKE '%-dedede%';
DELETE FROM logistics_partners           WHERE id::text LIKE '%-dedede%';
DELETE FROM confidential_commissions     WHERE id::text LIKE '%-dedede%';
DELETE FROM project_expenses             WHERE id::text LIKE '%-dedede%';
DELETE FROM project_notes                WHERE id::text LIKE '%-dedede%';
DELETE FROM business_projects            WHERE id::text LIKE '%-dedede%';
DELETE FROM crm_lead_activity            WHERE id::text LIKE '%-dedede%';
DELETE FROM crm_leads                    WHERE id::text LIKE '%-dedede%';
DELETE FROM line_billing_candidate_items WHERE id::text LIKE '%-dedede%';
DELETE FROM line_billing_candidates      WHERE id::text LIKE '%-dedede%';
DELETE FROM line_shipment_events         WHERE id::text LIKE '%-dedede%';
DELETE FROM line_shipment_items          WHERE id::text LIKE '%-dedede%';
DELETE FROM line_shipments               WHERE id::text LIKE '%-dedede%';
DELETE FROM line_purchase_order_items    WHERE id::text LIKE '%-dedede%';
DELETE FROM line_purchase_orders         WHERE id::text LIKE '%-dedede%';
DELETE FROM line_sales_order_items       WHERE id::text LIKE '%-dedede%';
DELETE FROM line_sales_orders            WHERE id::text LIKE '%-dedede%';
DELETE FROM customer_line_quote_items    WHERE id::text LIKE '%-dedede%';
DELETE FROM customer_line_quotes         WHERE id::text LIKE '%-dedede%';
DELETE FROM invoice_payments             WHERE id::text LIKE '%-dedede%';
DELETE FROM invoices                     WHERE id::text LIKE '%-dedede%';
DELETE FROM shipment_milestones          WHERE id::text LIKE '%-dedede%';
DELETE FROM shipments                    WHERE id::text LIKE '%-dedede%';
DELETE FROM purchase_orders              WHERE id::text LIKE '%-dedede%';
DELETE FROM sales_orders                 WHERE id::text LIKE '%-dedede%';
DELETE FROM customer_quotes              WHERE id::text LIKE '%-dedede%';
DELETE FROM rfq_line_offer_revisions     WHERE id::text LIKE '%-dedede%';
DELETE FROM supplier_offers              WHERE id::text LIKE '%-dedede%';
DELETE FROM rfq_line_items               WHERE id::text LIKE '%-dedede%';
DELETE FROM rfq_activity                 WHERE id::text LIKE '%-dedede%';
DELETE FROM rfqs                         WHERE id::text LIKE '%-dedede%';
DELETE FROM truck_product_suppliers      WHERE product_id::text LIKE '%-dedede%';
DELETE FROM truck_products               WHERE id::text LIKE '%-dedede%';
DELETE FROM truck_manufacturers          WHERE id::text LIKE '%-dedede%';
DELETE FROM consignees                   WHERE id::text LIKE '%-dedede%';
DELETE FROM business_entity_contacts     WHERE id::text LIKE '%-dedede%';
DELETE FROM business_entities            WHERE id::text LIKE '%-dedede%';
DELETE FROM suppliers                    WHERE id::text LIKE '%-dedede%';
DELETE FROM customers                    WHERE id::text LIKE '%-dedede%';

COMMIT;
