-- Demo data for presentations. NOT real business data.
-- Every row this script creates has an id whose last group starts with "dedede",
-- so scripts/demo-data/remove-demo-data.sql can delete exactly these rows.
-- Run once:  psql -v ON_ERROR_STOP=1 -f seed-demo-data.sql
-- It refuses to run twice (checks for existing demo customers).

BEGIN;

CREATE FUNCTION pg_temp.did() RETURNS uuid LANGUAGE sql AS $$
  SELECT (substr(gen_random_uuid()::text, 1, 24) || 'dedede' || substr(md5(random()::text), 1, 6))::uuid
$$;
CREATE FUNCTION pg_temp.ref(prefix text, id uuid) RETURNS text LANGUAGE sql AS $$
  SELECT prefix || '-' || upper(substr(id::text, 1, 12))
$$;

DO $seed$
DECLARE
  staff_ids uuid[];
  staff_names text[];
  n_staff int;
  cats uuid[];

  cust_names text[] := ARRAY['Meghna Motors Ltd','Padma Transport Co.','Chattogram Logistics Hub','Sylhet Fleet Services',
                             'Rupsha Heavy Vehicles','Dhaka Bus Lines','Karnaphuli Cargo','Jamuna Agro Haulage'];
  cust_cities text[] := ARRAY['Dhaka','Rajshahi','Chattogram','Sylhet','Khulna','Dhaka','Chattogram','Bogura'];
  cust_people text[] := ARRAY['Rafiqul Islam','Nusrat Jahan','Tanvir Ahmed','Farhana Akter','Mahbub Alam','Sabrina Chowdhury','Kamal Hossain','Shirin Sultana'];
  sup_names text[] := ARRAY['Shandong Heavy Parts Co.','Guangzhou AutoTech Ltd','Pune Drivetrain Pvt Ltd','Bursa Fren Sanayi',
                            'Osaka Truck Components','Hamburg Nutzfahrzeugteile GmbH'];
  sup_countries text[] := ARRAY['China','China','India','Turkey','Japan','Germany'];
  sup_cc text[] := ARRAY['CN','CN','IN','TR','JP','DE'];
  sup_cities text[] := ARRAY['Jinan','Guangzhou','Pune','Bursa','Osaka','Hamburg'];
  sup_ports text[] := ARRAY['Qingdao','Nansha','Nhava Sheva','Gemlik','Osaka','Hamburg'];

  prod_names text[] := ARRAY['Heavy-duty brake chamber T30/30','Diesel fuel injector 0445120','Clutch kit 430 mm',
                             'LED tail lamp assembly 24V','Air dryer cartridge','Turbocharger HX40W',
                             'Leaf spring assembly 10-leaf','Aluminium radiator assembly'];
  prod_codes text[] := ARRAY['BC-3030','FI-0445','CK-430','TL-24L','AD-110','TC-HX40','LS-10L','RA-AL9'];
  prod_hs text[] := ARRAY['87083010','84099990','87089300','85122090','84213990','84148090','87088000','87089100'];
  prod_cost numeric[] := ARRAY[38, 145, 310, 42, 27, 690, 260, 480];
  mfr_names text[] := ARRAY['Sinotruk Parts','Weichai Power Spares','Tata Genuine Parts','Hino Aftermarket'];
  mfr_countries text[] := ARRAY['China','China','India','Japan'];

  cust uuid[] := '{}';
  sup uuid[] := '{}';
  mfr uuid[] := '{}';
  prod uuid[] := '{}';
  lead_ids uuid[] := '{}';
  so_legacy uuid[] := '{}';
  ship_legacy uuid[] := '{}';
  rfq_ids uuid[] := '{}';

  i int; j int; k int;
  v_id uuid; v_rfq uuid; v_ent uuid; v_quote uuid; v_lq uuid; v_lso uuid; v_lpo uuid; v_lsh uuid; v_bill uuid;
  v_so uuid; v_po uuid; v_ship uuid; v_inv uuid; v_proj uuid; v_partner uuid;
  v_cust uuid; s1 int; s2 int; p1 int; p2 int;
  v_status text; v_qty numeric; v_price numeric; v_cost numeric; v_sell numeric;
  tot_cost numeric; tot_sell numeric;
  item_ids uuid[]; rev_ids uuid[]; qitem_ids uuid[]; soitem_ids uuid[]; poitem_ids uuid[];
  item_qty numeric[]; item_cost numeric[]; item_prod int[];
  v_offer uuid;
  who text; owner uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM customers WHERE id::text LIKE '%-dedede%') THEN
    RAISE EXCEPTION 'Demo data is already loaded; run remove-demo-data.sql first';
  END IF;

  SELECT array_agg(id ORDER BY created_at), array_agg(username ORDER BY created_at)
    INTO staff_ids, staff_names FROM staff_users WHERE enabled;
  n_staff := array_length(staff_ids, 1);
  IF n_staff IS NULL THEN RAISE EXCEPTION 'No enabled staff users to own demo records'; END IF;
  SELECT array_agg(id ORDER BY slug) INTO cats FROM truck_product_categories WHERE active;

  -- Customers, suppliers and their business entities + contacts
  FOR i IN 1..8 LOOP
    v_id := pg_temp.did(); cust := cust || v_id;
    INSERT INTO customers(id,name,email,phone,country,created_at)
    VALUES (v_id, cust_names[i], 'purchase@' || lower(regexp_replace(cust_names[i], '[^A-Za-z]', '', 'g')) || '.com.bd',
            '+880 1' || (700000000 + i * 1234567)::text, 'Bangladesh', now() - (90 - i * 5) * interval '1 day');
    v_ent := pg_temp.did();
    INSERT INTO business_entities(id,reference,kind,customer_id,legal_name,country_code,city,website,status,created_by,created_at)
    VALUES (v_ent, 'ENT-' || upper(replace(substr(v_ent::text,1,13),'-','')), 'CUSTOMER', v_id, cust_names[i], 'BD', cust_cities[i],
            'https://www.' || lower(regexp_replace(cust_names[i], '[^A-Za-z]', '', 'g')) || '.com.bd', 'ACTIVE', staff_names[1], now() - (90 - i * 5) * interval '1 day');
    INSERT INTO business_entity_contacts(id,entity_id,full_name,position_title,contact_role,email,phone,is_primary,created_by)
    VALUES (pg_temp.did(), v_ent, cust_people[i], 'Procurement Manager', 'BUYING',
            lower(split_part(cust_people[i],' ',1)) || '@' || lower(regexp_replace(cust_names[i], '[^A-Za-z]', '', 'g')) || '.com.bd',
            '+880 1' || (811000000 + i * 7654)::text, true, staff_names[1]);
  END LOOP;

  FOR i IN 1..6 LOOP
    v_id := pg_temp.did(); sup := sup || v_id;
    INSERT INTO suppliers(id,name,email,phone,country,created_at)
    VALUES (v_id, sup_names[i], 'sales@' || lower(regexp_replace(sup_names[i], '[^A-Za-z]', '', 'g')) || '.com',
            '+' || (40 + i)::text || ' ' || (5550100 + i * 37)::text, sup_countries[i], now() - (120 - i * 4) * interval '1 day');
    v_ent := pg_temp.did();
    INSERT INTO business_entities(id,reference,kind,supplier_id,legal_name,country_code,city,status,created_by)
    VALUES (v_ent, 'ENT-' || upper(replace(substr(v_ent::text,1,13),'-','')), 'SUPPLIER', v_id, sup_names[i], sup_cc[i], sup_cities[i], 'ACTIVE', staff_names[1]);
    INSERT INTO business_entity_contacts(id,entity_id,full_name,position_title,contact_role,email,is_primary,created_by)
    VALUES (pg_temp.did(), v_ent, 'Export Desk ' || sup_cities[i], 'Export Sales', 'BUYING',
            'export@' || lower(regexp_replace(sup_names[i], '[^A-Za-z]', '', 'g')) || '.com', true, staff_names[1]);
  END LOOP;

  -- Consignees
  FOR i IN 1..6 LOOP
    v_id := pg_temp.did();
    INSERT INTO consignees(id,code,customer_id,company_name,contact_name,email,phone,country_code,address,created_by)
    VALUES (v_id, 'CNE-' || upper(replace(substr(v_id::text,1,13),'-','')), cust[i], cust_names[i] || ' (Import Unit)', cust_people[i],
            'import@' || lower(regexp_replace(cust_names[i], '[^A-Za-z]', '', 'g')) || '.com.bd', '+880 2 55' || (10000 + i * 311)::text,
            'BD', 'Plot ' || (10 + i * 3)::text || ', BSCIC Industrial Area, ' || cust_cities[i] || ', Bangladesh', staff_names[1]);
  END LOOP;

  -- Truck product catalogue
  FOR i IN 1..4 LOOP
    v_id := pg_temp.did(); mfr := mfr || v_id;
    INSERT INTO truck_manufacturers(id,name,country,website) VALUES (v_id, mfr_names[i], mfr_countries[i], NULL);
  END LOOP;
  IF cats IS NOT NULL THEN
    FOR i IN 1..8 LOOP
      v_id := pg_temp.did(); prod := prod || v_id;
      INSERT INTO truck_products(id,category_id,manufacturer_id,model_code,model_name,brand,description,status,created_by,approved_by,approved_at)
      VALUES (v_id, cats[1 + (i - 1) % array_length(cats,1)], mfr[1 + (i - 1) % 4], prod_codes[i], prod_names[i], mfr_names[1 + (i - 1) % 4],
              'Aftermarket replacement part for heavy trucks and buses. Demo catalogue entry.',
              CASE WHEN i = 8 THEN 'DRAFT' ELSE 'ACTIVE' END, staff_names[1],
              CASE WHEN i = 8 THEN NULL ELSE staff_names[1] END, CASE WHEN i = 8 THEN NULL ELSE now() - interval '20 days' END);
      INSERT INTO truck_product_suppliers(product_id,supplier_id) VALUES (v_id, sup[1 + (i - 1) % 6]);
      INSERT INTO truck_product_suppliers(product_id,supplier_id) VALUES (v_id, sup[1 + (i + 1) % 6]);
    END LOOP;
  END IF;

  -- RFQs and the whole order chain (legacy single-line chain + line-item chain)
  FOR i IN 1..10 LOOP
    v_rfq := pg_temp.did(); rfq_ids := rfq_ids || v_rfq;
    v_cust := cust[1 + (i - 1) % 8];
    s1 := 1 + i % 6; s2 := 1 + (i + 2) % 6;
    p1 := 1 + (i - 1) % 8; p2 := 1 + i % 8;
    v_status := CASE WHEN i <= 2 THEN 'NEW' WHEN i <= 4 THEN 'SOURCING' WHEN i <= 7 THEN 'READY_FOR_QUOTE' ELSE 'CLOSED' END;
    v_qty := 40 + i * 20;
    INSERT INTO rfqs(id,reference,customer_id,subject,details,quantity,unit,currency,deadline,status,created_at,updated_at)
    VALUES (v_rfq, pg_temp.ref('RFQ', v_rfq), v_cust, prod_names[p1] || ' + ' || prod_names[p2],
            'Customer needs genuine-equivalent parts for fleet maintenance. CIF Chattogram preferred.',
            v_qty, 'pcs', 'USD', current_date + (30 - i * 2), v_status,
            now() - (60 - i * 5) * interval '1 day', now() - (40 - i * 3) * interval '1 day');
    INSERT INTO rfq_activity(id,rfq_id,actor,action,detail,created_at)
    VALUES (pg_temp.did(), v_rfq, staff_names[1 + i % n_staff], 'CREATED', 'RFQ received from customer', now() - (60 - i * 5) * interval '1 day');

    -- line items
    item_ids := '{}'; item_qty := '{}'; item_prod := '{}';
    FOR j IN 1..2 LOOP
      v_id := pg_temp.did(); item_ids := item_ids || v_id;
      k := CASE WHEN j = 1 THEN p1 ELSE p2 END; item_prod := item_prod || k;
      item_qty := item_qty || (v_qty / j);
      INSERT INTO rfq_line_items(id,rfq_id,line_number,product_name,specifications,hs_code,quantity,unit,origin_country,target_destination,truck_product_id)
      VALUES (v_id, v_rfq, j, prod_names[k], 'OEM-equivalent, 12-month warranty, export packing', prod_hs[k], v_qty / j, 'pcs',
              sup_countries[s1], 'Chattogram, Bangladesh', CASE WHEN array_length(prod,1) >= k THEN prod[k] END);
    END LOOP;

    CONTINUE WHEN i <= 2;

    -- supplier offers (legacy) and per-line offer revisions
    v_offer := pg_temp.did();
    INSERT INTO supplier_offers(id,rfq_id,supplier_id,unit_price,moq,lead_days,notes)
    VALUES (v_offer, v_rfq, sup[s1], prod_cost[p1], 20, 25 + i, 'FOB ' || sup_ports[s1] || ', T/T 30% advance');
    INSERT INTO supplier_offers(id,rfq_id,supplier_id,unit_price,moq,lead_days,notes)
    VALUES (pg_temp.did(), v_rfq, sup[s2], round(prod_cost[p1] * 1.08, 2), 50, 35 + i, 'FOB ' || sup_ports[s2]);
    rev_ids := '{}'; item_cost := '{}';
    FOR j IN 1..2 LOOP
      v_id := pg_temp.did(); rev_ids := rev_ids || v_id;
      item_cost := item_cost || prod_cost[item_prod[j]];
      INSERT INTO rfq_line_offer_revisions(id,rfq_id,item_id,supplier_id,revision_number,unit_price,moq,lead_days,incoterm,port,notes,created_by)
      VALUES (v_id, v_rfq, item_ids[j], sup[s1], 1, prod_cost[item_prod[j]], 20, 25 + i, 'FOB', sup_ports[s1], 'Best price', staff_names[1 + i % n_staff]);
      INSERT INTO rfq_line_offer_revisions(id,rfq_id,item_id,supplier_id,revision_number,unit_price,moq,lead_days,incoterm,port,created_by)
      VALUES (pg_temp.did(), v_rfq, item_ids[j], sup[s2], 1, round(prod_cost[item_prod[j]] * 1.08, 2), 50, 35 + i, 'CIF', 'Chattogram', staff_names[1 + i % n_staff]);
    END LOOP;

    CONTINUE WHEN i <= 4;

    -- legacy customer quote and downstream chain
    v_quote := pg_temp.did();
    INSERT INTO customer_quotes(id,rfq_id,version,unit_price,quantity,currency,valid_until,status,created_by,approved_by)
    VALUES (v_quote, v_rfq, 1, round(prod_cost[p1] * 1.22, 2), v_qty, 'USD', current_date + 21,
            CASE WHEN i = 5 THEN 'SUBMITTED' ELSE 'APPROVED' END, staff_names[1 + i % n_staff], CASE WHEN i = 5 THEN NULL ELSE staff_names[1] END);

    -- line quote
    v_lq := pg_temp.did(); qitem_ids := '{}'; tot_cost := 0; tot_sell := 0;
    FOR j IN 1..2 LOOP
      tot_cost := tot_cost + round(item_qty[j] * item_cost[j], 2);
      tot_sell := tot_sell + round(item_qty[j] * round(item_cost[j] * 1.22, 4), 2);
    END LOOP;
    INSERT INTO customer_line_quotes(id,rfq_id,version,currency,status,valid_until,total_cost,total_sell,gross_contribution,created_by,reviewed_by,reviewed_at,review_notes)
    VALUES (v_lq, v_rfq, 1, 'USD', CASE WHEN i = 5 THEN 'DRAFT' WHEN i = 6 THEN 'SUBMITTED' ELSE 'APPROVED' END, current_date + 21,
            tot_cost, tot_sell, tot_sell - tot_cost, staff_names[1 + i % n_staff],
            CASE WHEN i >= 7 THEN staff_names[1] END, CASE WHEN i >= 7 THEN now() - interval '10 days' END,
            CASE WHEN i >= 7 THEN 'Margin OK, approved' END);
    FOR j IN 1..2 LOOP
      v_id := pg_temp.did(); qitem_ids := qitem_ids || v_id;
      INSERT INTO customer_line_quote_items(id,quote_id,rfq_item_id,source_revision_id,supplier_id,product_name,unit,quantity,source_unit_cost,sell_unit_price,cost_total,sell_total)
      VALUES (v_id, v_lq, item_ids[j], rev_ids[j], sup[s1], prod_names[item_prod[j]], 'pcs', item_qty[j], item_cost[j],
              round(item_cost[j] * 1.22, 4), round(item_qty[j] * item_cost[j], 2), round(item_qty[j] * round(item_cost[j] * 1.22, 4), 2));
    END LOOP;

    CONTINUE WHEN i <= 6;

    -- legacy sales order + purchase order
    v_so := pg_temp.did(); so_legacy := so_legacy || v_so;
    INSERT INTO sales_orders(id,reference,quote_id,rfq_id,customer_id,total_amount,currency,status)
    VALUES (v_so, pg_temp.ref('SO', v_so), v_quote, v_rfq, v_cust, round(v_qty * round(prod_cost[p1] * 1.22, 2), 2), 'USD',
            CASE WHEN i = 10 THEN 'COMPLETED' WHEN i >= 8 THEN 'IN_PROGRESS' ELSE 'CONFIRMED' END);
    v_po := pg_temp.did();
    INSERT INTO purchase_orders(id,reference,sales_order_id,supplier_offer_id,supplier_id,quantity,unit_price,total_amount,currency,status)
    VALUES (v_po, pg_temp.ref('PO', v_po), v_so, v_offer, sup[s1], v_qty, prod_cost[p1], round(v_qty * prod_cost[p1], 2), 'USD',
            CASE WHEN i = 10 THEN 'RECEIVED' ELSE 'ISSUED' END);

    CONTINUE WHEN i <= 7;

    -- legacy shipment, milestones, invoices, payments
    v_ship := pg_temp.did(); ship_legacy := ship_legacy || v_ship;
    INSERT INTO shipments(id,reference,sales_order_id,purchase_order_id,origin,destination,carrier,tracking_number,etd,eta,atd,ata,status)
    VALUES (v_ship, pg_temp.ref('SHP', v_ship), v_so, v_po, sup_ports[s1] || ', ' || sup_countries[s1], 'Chattogram, Bangladesh',
            (ARRAY['Maersk','MSC','ONE'])[i - 7], 'MSKU' || (4410000 + i * 913)::text,
            current_date - (30 - i * 2), current_date + (i - 9) * 6 + 4,
            CASE WHEN i >= 9 THEN current_date - (30 - i * 2) END, CASE WHEN i = 10 THEN current_date - 2 END,
            CASE WHEN i = 8 THEN 'BOOKED' WHEN i = 9 THEN 'IN_TRANSIT' ELSE 'DELIVERED' END);
    INSERT INTO shipment_milestones(id,shipment_id,event,notes,actor,occurred_at)
    VALUES (pg_temp.did(), v_ship, 'BOOKED', 'Space confirmed with carrier', staff_names[1], now() - interval '25 days');
    IF i >= 9 THEN
      INSERT INTO shipment_milestones(id,shipment_id,event,notes,actor,occurred_at)
      VALUES (pg_temp.did(), v_ship, 'IN_TRANSIT', 'Vessel departed', staff_names[1], now() - interval '14 days');
    END IF;
    IF i = 10 THEN
      INSERT INTO shipment_milestones(id,shipment_id,event,notes,actor,occurred_at)
      VALUES (pg_temp.did(), v_ship, 'DELIVERED', 'Cleared customs, delivered to consignee', staff_names[1], now() - interval '2 days');
    END IF;

    v_inv := pg_temp.did();
    INSERT INTO invoices(id,reference,sales_order_id,invoice_type,amount,currency,due_date,status)
    VALUES (v_inv, pg_temp.ref('INV', v_inv), v_so, 'RECEIVABLE', round(v_qty * round(prod_cost[p1] * 1.22, 2), 2), 'USD',
            current_date + (i - 9) * 15, CASE WHEN i = 10 THEN 'PAID' ELSE 'ISSUED' END);
    IF i = 10 THEN
      INSERT INTO invoice_payments(id,invoice_id,reference,amount,paid_on,recorded_by)
      VALUES (pg_temp.did(), v_inv, 'TT-DBBL-' || (88120 + i)::text, round(v_qty * round(prod_cost[p1] * 1.22, 2), 2), current_date - 3, staff_names[1]);
    END IF;
    IF i >= 9 THEN
      v_inv := pg_temp.did();
      INSERT INTO invoices(id,reference,sales_order_id,purchase_order_id,invoice_type,amount,currency,due_date,status)
      VALUES (v_inv, pg_temp.ref('INV', v_inv), v_so, v_po, 'PAYABLE', round(v_qty * prod_cost[p1], 2), 'USD', current_date + 10,
              CASE WHEN i = 10 THEN 'PAID' ELSE 'ISSUED' END);
      IF i = 10 THEN
        INSERT INTO invoice_payments(id,invoice_id,reference,amount,paid_on,recorded_by)
        VALUES (pg_temp.did(), v_inv, 'TT-OUT-' || (55010 + i)::text, round(v_qty * prod_cost[p1], 2), current_date - 12, staff_names[1]);
      END IF;
    END IF;

    -- line-item chain: sales order, purchase order, shipment, billing
    v_lso := pg_temp.did(); soitem_ids := '{}';
    INSERT INTO line_sales_orders(id,reference,quote_id,rfq_id,customer_id,currency,total_amount,status,created_by,confirmed_by)
    VALUES (v_lso, pg_temp.ref('LSO', v_lso), v_lq, v_rfq, v_cust, 'USD', tot_sell, 'CONFIRMED', staff_names[1 + i % n_staff], staff_names[1]);
    FOR j IN 1..2 LOOP
      v_id := pg_temp.did(); soitem_ids := soitem_ids || v_id;
      INSERT INTO line_sales_order_items(id,sales_order_id,quote_line_id,rfq_item_id,source_revision_id,supplier_id,product_name,unit,quantity,sell_unit_price,sell_total,source_unit_cost,cost_total)
      VALUES (v_id, v_lso, qitem_ids[j], item_ids[j], rev_ids[j], sup[s1], prod_names[item_prod[j]], 'pcs', item_qty[j],
              round(item_cost[j] * 1.22, 4), round(item_qty[j] * round(item_cost[j] * 1.22, 4), 2), item_cost[j], round(item_qty[j] * item_cost[j], 2));
    END LOOP;
    v_lpo := pg_temp.did(); poitem_ids := '{}';
    INSERT INTO line_purchase_orders(id,reference,sales_order_id,supplier_id,currency,total_amount,status,created_by,issued_by)
    VALUES (v_lpo, pg_temp.ref('LPO', v_lpo), v_lso, sup[s1], 'USD', tot_cost, 'ISSUED', staff_names[1 + i % n_staff], staff_names[1]);
    FOR j IN 1..2 LOOP
      v_id := pg_temp.did(); poitem_ids := poitem_ids || v_id;
      INSERT INTO line_purchase_order_items(id,purchase_order_id,sales_order_item_id,source_revision_id,product_name,unit,quantity,unit_cost,cost_total)
      VALUES (v_id, v_lpo, soitem_ids[j], rev_ids[j], prod_names[item_prod[j]], 'pcs', item_qty[j], item_cost[j], round(item_qty[j] * item_cost[j], 2));
    END LOOP;
    v_lsh := pg_temp.did();
    INSERT INTO line_shipments(id,reference,sales_order_id,purchase_order_id,origin,destination,carrier,tracking_number,etd,eta,atd,ata,status,created_by)
    VALUES (v_lsh, 'LSH-' || upper(substr(v_lsh::text,1,12)), v_lso, v_lpo, sup_ports[s1] || ', ' || sup_countries[s1], 'Chattogram, Bangladesh',
            (ARRAY['Maersk','MSC','ONE'])[i - 7], 'MEDU' || (7720000 + i * 577)::text,
            current_date - (30 - i * 2), current_date - (30 - i * 2) + 22,
            CASE WHEN i >= 9 THEN current_date - (30 - i * 2) END, CASE WHEN i = 10 THEN current_date - (30 - i * 2) + 21 END,
            CASE WHEN i = 8 THEN 'BOOKED' WHEN i = 9 THEN 'IN_TRANSIT' ELSE 'DELIVERED' END, staff_names[1]);
    FOR j IN 1..2 LOOP
      INSERT INTO line_shipment_items(id,shipment_id,purchase_order_item_id,product_name,quantity,unit)
      VALUES (pg_temp.did(), v_lsh, poitem_ids[j], prod_names[item_prod[j]], item_qty[j], 'pcs');
    END LOOP;
    INSERT INTO line_shipment_events(id,shipment_id,event,notes,actor,occurred_at)
    VALUES (pg_temp.did(), v_lsh, 'BOOKED', 'Booking confirmed', staff_names[1], now() - interval '24 days');
    IF i >= 9 THEN
      INSERT INTO line_shipment_events(id,shipment_id,event,notes,actor,occurred_at)
      VALUES (pg_temp.did(), v_lsh, 'IN_TRANSIT', 'On board vessel', staff_names[1], now() - interval '13 days');
    END IF;
    IF i = 10 THEN
      INSERT INTO line_shipment_events(id,shipment_id,event,notes,actor,occurred_at)
      VALUES (pg_temp.did(), v_lsh, 'DELIVERED', 'Delivered to customer warehouse', staff_names[1], now() - interval '1 day');
    END IF;

    IF i >= 9 THEN
      v_bill := pg_temp.did();
      INSERT INTO line_billing_candidates(id,reference,sales_order_id,customer_id,currency,amount,due_date,status,created_by,reviewed_by,review_notes)
      VALUES (v_bill, pg_temp.ref('BILL', v_bill), v_lso, v_cust, 'USD', tot_sell, current_date + 20,
              CASE WHEN i = 10 THEN 'REVIEWED' ELSE 'DRAFT' END, staff_names[1 + i % n_staff],
              CASE WHEN i = 10 THEN staff_names[1] END, CASE WHEN i = 10 THEN 'Checked against packing list' END);
      FOR j IN 1..2 LOOP
        INSERT INTO line_billing_candidate_items(id,billing_id,sales_order_item_id,product_name,unit,quantity,sell_unit_price,line_total)
        VALUES (pg_temp.did(), v_bill, soitem_ids[j], prod_names[item_prod[j]], 'pcs', item_qty[j],
                round(item_cost[j] * 1.22, 4), round(item_qty[j] * round(item_cost[j] * 1.22, 4), 2));
      END LOOP;
    END IF;
  END LOOP;

  -- CRM leads and activity
  FOR i IN 1..10 LOOP
    v_id := pg_temp.did(); lead_ids := lead_ids || v_id;
    who := staff_names[1 + i % n_staff]; owner := staff_ids[1 + i % n_staff];
    INSERT INTO crm_leads(id,reference,customer_id,company_name,contact_name,contact_email,source,subject,description,status,owner_id,next_follow_up,created_by,created_at,updated_at)
    VALUES (v_id, pg_temp.ref('LEAD', v_id), CASE WHEN i <= 6 THEN cust[i] END,
            (ARRAY['Meghna Motors Ltd','Padma Transport Co.','Chattogram Logistics Hub','Sylhet Fleet Services','Rupsha Heavy Vehicles','Dhaka Bus Lines',
                   'Barisal River Freight','Cumilla Cold Chain','Narayanganj Steel Movers','Rangpur Tea Transport'])[i],
            (ARRAY['Rafiqul Islam','Nusrat Jahan','Tanvir Ahmed','Farhana Akter','Mahbub Alam','Sabrina Chowdhury','Arif Rahman','Lima Begum','Sohel Rana','Taslima Khatun'])[i],
            'contact' || i::text || '@example.com.bd',
            (ARRAY['WEBSITE','EMAIL','REFERRAL','WECHAT','MANUAL'])[1 + i % 5],
            (ARRAY['Brake parts for 40-truck fleet','Annual spare parts contract','Turbochargers for Hino 500','Clutch kits urgent',
                   'LED lighting retrofit','Bus radiator replacement','Freight quote Shanghai to Chattogram','Reefer truck parts',
                   'Leaf springs for dump trucks','Air dryer cartridges bulk'])[i],
            'Enquiry captured for demo purposes.',
            (ARRAY['NEW','NEW','CONTACTED','CONTACTED','QUALIFIED','QUALIFIED','WON','WON','LOST','NEW'])[i],
            owner, current_date + (i % 7), who, now() - (40 - i * 3) * interval '1 day', now() - (20 - i) * interval '1 day');
    INSERT INTO crm_lead_activity(id,lead_id,activity_type,note,next_follow_up,actor,created_at)
    VALUES (pg_temp.did(), v_id, (ARRAY['CALL','EMAIL','MEETING','WECHAT','NOTE'])[1 + i % 5],
            (ARRAY['Discussed volumes and delivery timeline','Sent catalogue and price list','Met at Dhaka office, keen on annual deal',
                   'Shared samples photos on WeChat','Waiting for budget approval'])[1 + i % 5],
            current_date + (i % 7), who, now() - (15 - i) * interval '1 day');
  END LOOP;

  -- Projects (jobs), notes, expenses, confidential commissions
  FOR i IN 1..5 LOOP
    v_proj := pg_temp.did();
    owner := staff_ids[1 + i % n_staff];
    INSERT INTO business_projects(id,reference,customer_id,lead_id,sales_order_id,title,description,owner_id,status,due_date,created_by,created_at)
    VALUES (v_proj, pg_temp.ref('JOB', v_proj), cust[i], CASE WHEN i <= 2 THEN lead_ids[6 + i] END,
            CASE WHEN i <= array_length(so_legacy,1) THEN so_legacy[i] END,
            (ARRAY['Fleet brake overhaul 2027','Annual spares programme','Hino turbo replacement','Bus radiator retrofit','Dump truck suspension upgrade'])[i],
            'Demo project for presentation.', owner,
            (ARRAY['ACTIVE','ACTIVE','PLANNED','ON_HOLD','COMPLETED'])[i], current_date + i * 20, staff_names[1], now() - (50 - i * 6) * interval '1 day');
    INSERT INTO project_notes(id,project_id,author,note) VALUES
      (pg_temp.did(), v_proj, staff_names[1], 'Kick-off call done; customer confirmed specs.'),
      (pg_temp.did(), v_proj, staff_names[1 + i % n_staff], 'Supplier samples approved by customer engineer.');
    FOR j IN 1..3 LOOP
      v_id := pg_temp.did();
      INSERT INTO project_expenses(id,reference,project_id,category,description,amount,currency,incurred_on,status,created_by,approved_by)
      VALUES (v_id, pg_temp.ref('EXP', v_id), v_proj, (ARRAY['FREIGHT','CUSTOMS','BANK_FEES'])[j],
              (ARRAY['Ocean freight 1x40HC','Customs duty and port charges','LC opening charges'])[j],
              (ARRAY[1850, 920, 145])[j] + i * 37, 'USD', current_date - (20 - j * 3 - i), CASE WHEN j = 3 AND i % 2 = 0 THEN 'DRAFT' ELSE 'APPROVED' END,
              staff_names[1 + i % n_staff], CASE WHEN j = 3 AND i % 2 = 0 THEN NULL ELSE staff_names[1] END);
    END LOOP;
    v_id := pg_temp.did();
    INSERT INTO confidential_commissions(id,reference,project_id,beneficiary_type,beneficiary,basis_amount,rate_percent,commission_amount,currency,status,created_by,approved_by)
    VALUES (v_id, pg_temp.ref('COM', v_id), v_proj, (ARRAY['STAFF','KEY_PERSON','CNEE','OTHER','STAFF'])[i],
            (ARRAY['BD sales team','Fleet consultant','Consignee agent','Referral partner','BD sales team'])[i],
            20000 + i * 4500, 2.5, round((20000 + i * 4500) * 0.025, 2), 'USD', CASE WHEN i <= 3 THEN 'APPROVED' ELSE 'DRAFT' END,
            staff_names[1], CASE WHEN i <= 3 THEN staff_names[1] END);
  END LOOP;

  -- Logistics partners
  FOR i IN 1..8 LOOP
    v_partner := pg_temp.did();
    INSERT INTO logistics_partners(id,reference,company_name,company_name_normalized,country_code,country_name,source_region,city,website,primary_phone,primary_email,
                                   verification_status,outreach_status,internal_notes,confidence_score,created_by)
    VALUES (v_partner, pg_temp.ref('PRT', v_partner),
            (ARRAY['Bengal Bay Freight','Sino-Asia Forwarding','Gulf Link Logistics','Mumbai Sea Movers','Anatolia Cargo','Rotterdam Shipping Partners','Kowloon Air Cargo','Colombo Transit Lines'])[i],
            lower((ARRAY['Bengal Bay Freight','Sino-Asia Forwarding','Gulf Link Logistics','Mumbai Sea Movers','Anatolia Cargo','Rotterdam Shipping Partners','Kowloon Air Cargo','Colombo Transit Lines'])[i]),
            (ARRAY['BD','CN','AE','IN','TR','NL','HK','LK'])[i],
            (ARRAY['Bangladesh','China','United Arab Emirates','India','Turkey','Netherlands','Hong Kong','Sri Lanka'])[i],
            (ARRAY['South Asia','East Asia','Middle East','South Asia','Europe','Europe','East Asia','South Asia'])[i],
            (ARRAY['Chattogram','Shanghai','Dubai','Mumbai','Istanbul','Rotterdam','Hong Kong','Colombo'])[i],
            NULL, '+00 555 01' || (10 + i)::text, 'ops' || i::text || '@example-forwarder.com',
            (ARRAY['REPUTABLE_PARTNER','VETTED','VETTED','CONTACTED','UNVERIFIED','REPUTABLE_PARTNER','CONTACTED','UNVERIFIED'])[i],
            (ARRAY['CONTACTED','ELIGIBLE_FOR_OUTREACH','CONTACTED','ELIGIBLE_FOR_OUTREACH','DO_NOT_CONTACT','CONTACTED','ELIGIBLE_FOR_OUTREACH','DO_NOT_CONTACT'])[i],
            'Demo partner record.', 60 + i * 4, staff_names[1]);
    INSERT INTO partner_contacts(id,partner_id,full_name,position_title,email,phone,communication_channel,is_primary,consent_status)
    VALUES (pg_temp.did(), v_partner, (ARRAY['Imran Hossain','Li Wei','Ahmed Al-Mansoori','Priya Sharma','Emre Yilmaz','Jan de Vries','Chan Ka Ming','Nimal Perera'])[i],
            'Operations Manager', 'ops' || i::text || '@example-forwarder.com', '+00 555 02' || (10 + i)::text, 'EMAIL', true,
            CASE WHEN i % 3 = 0 THEN 'UNKNOWN' ELSE 'OPT_IN' END);
    INSERT INTO partner_capabilities(id,partner_id,capability_type,description,warehouse_sqm,truck_fleet_count)
    VALUES (pg_temp.did(), v_partner, (ARRAY['SEA_FREIGHT','AIR_FREIGHT','CUSTOMS_BROKERAGE','WAREHOUSING'])[1 + i % 4],
            'Regular FCL/LCL consolidation and door delivery', 1500 + i * 250, 10 + i * 3);
    INSERT INTO partner_freight_routes(id,partner_id,origin_raw,origin_code,destination_raw,destination_code,transport_mode,transit_days,carrier_details)
    VALUES (pg_temp.did(), v_partner, (ARRAY['Chattogram','Shanghai','Jebel Ali','Nhava Sheva','Istanbul','Rotterdam','Hong Kong','Colombo'])[i],
            (ARRAY['BDCGP','CNSHA','AEJEA','INNSA','TRIST','NLRTM','HKHKG','LKCMB'])[i], 'Chattogram', 'BDCGP',
            (ARRAY['SEA_FCL','SEA_FCL','SEA_LCL','SEA_FCL','MULTIMODAL','SEA_FCL','AIR','SEA_LCL'])[i], 5 + i * 3, 'Weekly sailing');
  END LOOP;

  -- Work tasks
  FOR i IN 1..8 LOOP
    INSERT INTO work_tasks(id,title,description,assignee_id,rfq_id,shipment_id,due_date,priority,status)
    VALUES (pg_temp.did(),
            (ARRAY['Chase supplier for revised price','Send quote to customer','Book container space','Collect commercial invoice',
                   'Follow up on payment','Check packing list','Update customer on ETA','Prepare LC documents'])[i],
            'Demo task.', staff_ids[1 + i % n_staff],
            CASE WHEN i <= 4 THEN rfq_ids[2 + i] END, CASE WHEN i > 4 AND i - 4 <= coalesce(array_length(ship_legacy,1),0) THEN ship_legacy[i - 4] END,
            current_date + (i - 3), (ARRAY['HIGH','NORMAL','LOW'])[1 + i % 3], (ARRAY['TODO','IN_PROGRESS','DONE'])[1 + i % 3]);
  END LOOP;

  -- Recent activity feed
  FOR i IN 1..10 LOOP
    INSERT INTO audit_events(id,actor,action,entity_type,entity_id,detail,created_at)
    VALUES (pg_temp.did(), staff_names[1 + i % n_staff], (ARRAY['CREATED','UPDATED','APPROVED','STATUS_CHANGED'])[1 + i % 4], 'RFQ', rfq_ids[i],
            'Demo activity', now() - (i * 7) * interval '1 hour');
  END LOOP;
END
$seed$;

COMMIT;
