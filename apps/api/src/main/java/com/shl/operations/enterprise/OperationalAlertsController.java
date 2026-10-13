package com.shl.operations.enterprise;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

/** Role-scoped operational due dates; nothing is pushed to external messaging systems. */
@RestController
@RequestMapping("/api/alerts")
@PreAuthorize("hasAnyRole('ADMIN','MANAGEMENT','BD','SOURCING','LOGISTICS','FINANCE')")
public class OperationalAlertsController
{
    private final JdbcTemplate db;
    public OperationalAlertsController(JdbcTemplate db)
    {
        this.db=db;
    }
    public record Alert(String source,String reference,String title,LocalDate dueDate,
        String urgency,String url)
        {
        }
    public record Feed(List<Alert> items,int overdue,int dueToday,int upcoming,String timezone)
    {
    }

    private String urgency(LocalDate date,LocalDate today)
    {
        if(date.isBefore(today))return "OVERDUE";
        if(date.isEqual(today))return "DUE_TODAY";
        return "UPCOMING";
    }
    private boolean role(String authority)
    {
        var authentication=SecurityContextHolder.getContext().getAuthentication();
        return authentication!=null&&authentication.getAuthorities().stream()
            .anyMatch(a->authority.equals(a.getAuthority()));
    }
    private boolean anyRole(String...roles)
    {
        return Arrays.stream(roles).anyMatch(x->role("ROLE_"+x));
    }
    @GetMapping
    public Feed feed()
    {
        LocalDate today=LocalDate.now(ZoneOffset.UTC),end=today.plusDays(7);
        String me=SecurityContextHolder.getContext().getAuthentication().getName();
        boolean manager=anyRole("ADMIN","MANAGEMENT");
        List<Alert> alerts=new ArrayList<>();


        String tasks="""
            SELECT t.title,t.due_date,t.id FROM work_tasks t
            JOIN staff_users s ON s.id=t.assignee_id
            WHERE t.status <> 'DONE' AND t.due_date IS NOT NULL
              AND t.due_date <= ?
            """+(manager?"":" AND s.username=?")+
            " ORDER BY t.due_date ASC,t.id ASC LIMIT 60";
        Object[] args=manager?new Object[]{end}:new Object[]{end,me};
        alerts.addAll(db.query(tasks,(rs,i)->new Alert("TASK",
            rs.getObject("id").toString(),rs.getString("title"),
            rs.getObject("due_date",LocalDate.class),
            urgency(rs.getObject("due_date",LocalDate.class),today),
            "/workspace/enterprise/tasks"),args));

        if(anyRole("ADMIN","MANAGEMENT","BD"))
        {
            String leads="""
                SELECT l.reference,l.subject,l.next_follow_up FROM crm_leads l
                LEFT JOIN staff_users s ON s.id=l.owner_id
                WHERE l.status NOT IN ('WON','LOST')
                  AND l.next_follow_up IS NOT NULL AND l.next_follow_up <= ?
                """+(manager?"":" AND s.username=?")+
                " ORDER BY l.next_follow_up ASC,l.id ASC LIMIT 40";
            alerts.addAll(db.query(leads,(rs,i)->
            {
                LocalDate date=rs.getObject("next_follow_up",LocalDate.class);
                return new Alert("LEAD",rs.getString("reference"),rs.getString("subject"),
                    date,urgency(date,today),"/workspace/growth/leads");
            },manager?new Object[]{end}:new Object[]{end,me}));
        }
        String projects="""
            SELECT p.reference,p.title,p.due_date FROM business_projects p
            JOIN staff_users s ON s.id=p.owner_id
            WHERE p.status IN ('PLANNED','ACTIVE','ON_HOLD')
              AND p.due_date IS NOT NULL AND p.due_date <= ?
            """+(manager?"":" AND s.username=?")+
            " ORDER BY p.due_date ASC,p.id ASC LIMIT 40";
        alerts.addAll(db.query(projects,(rs,i)->
        {
            LocalDate date=rs.getObject("due_date",LocalDate.class);
            return new Alert("PROJECT",rs.getString("reference"),rs.getString("title"),
                date,urgency(date,today),"/workspace/growth/projects");
        },manager?new Object[]{end}:new Object[]{end,me}));

        if(anyRole("ADMIN","MANAGEMENT","LOGISTICS","SOURCING"))
        {
            alerts.addAll(db.query("""
                SELECT reference,eta FROM shipments
                WHERE status IN ('BOOKED','IN_TRANSIT')
                  AND eta IS NOT NULL AND eta <= ?
                ORDER BY eta,id LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("eta",LocalDate.class);
                return new Alert("SHIPMENT",rs.getString("reference"),
                    "Shipment estimated arrival",date,urgency(date,today),
                    "/workspace/enterprise/shipments");
            },end));
        }


        if(anyRole("ADMIN","MANAGEMENT","LOGISTICS","SOURCING"))
        {
            alerts.addAll(db.query("""
                SELECT sh.id AS shipment_id,sh.reference,sh.etd,so.rfq_id,
                  COUNT(d.kind) FILTER (WHERE d.status='REPORTED_RECEIVED') AS reported
                FROM line_shipments sh
                JOIN line_sales_orders so ON so.id=sh.sales_order_id
                LEFT JOIN line_shipment_document_checklist d ON d.shipment_id=sh.id
                WHERE sh.status IN ('BOOKED','IN_TRANSIT')
                  AND sh.etd IS NOT NULL AND sh.etd <= ?
                GROUP BY sh.id,so.rfq_id
                HAVING COUNT(d.kind) FILTER (WHERE d.status='REPORTED_RECEIVED') < 5
                ORDER BY sh.etd ASC,sh.id ASC LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("etd",LocalDate.class);
                long missing=5-rs.getLong("reported");
                return new Alert("SHIPMENT_DOCUMENTS",rs.getString("reference"),
                    missing+" shipping document requirement(s) not reported received",
                    date,urgency(date,today),
                    "/workspace/shipments/line?shipmentId="+rs.getObject("shipment_id"));
            },end));
        }
        if(anyRole("ADMIN","MANAGEMENT","SOURCING"))
        {
            alerts.addAll(db.query("""
                SELECT e.supplier_id,s.name,e.kind,e.expires_on
                FROM supplier_compliance_evidence e
                JOIN supplier_compliance_reviews r ON r.evidence_id=e.id
                JOIN suppliers s ON s.id=e.supplier_id
                WHERE r.decision='APPROVED' AND e.expires_on IS NOT NULL
                  AND e.expires_on<=?
                ORDER BY e.expires_on ASC,e.id ASC LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("expires_on",LocalDate.class);
                return new Alert("SUPPLIER_DOCUMENT",rs.getString("name"),
                    "Staff-reviewed "+rs.getString("kind").replace('_',' ')+
                    " reference expires or has expired",date,urgency(date,today),
                    "/workspace/suppliers/compliance?supplierId="+rs.getObject("supplier_id"));
            },end));
        }
        if(anyRole("ADMIN","MANAGEMENT","SOURCING"))
        {
            alerts.addAll(db.query("""
                SELECT p.reference,m.kind,m.target_date,so.rfq_id
                FROM line_po_production_milestones m
                JOIN line_purchase_orders p ON p.id=m.purchase_order_id
                JOIN line_sales_orders so ON so.id=p.sales_order_id
                WHERE p.status='ISSUED' AND m.status<>'COMPLETED'
                  AND m.target_date<=?
                ORDER BY m.target_date ASC,m.id ASC LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("target_date",LocalDate.class);
                return new Alert("FACTORY_MILESTONE",rs.getString("reference"),
                    "Staff-reported factory "+rs.getString("kind").replace('_',' ')+
                    " milestone requires review",date,urgency(date,today),
                    "/workspace/enterprise/line-quotes?rfqId="+rs.getObject("rfq_id"));
            },end));
        }
        if(anyRole("ADMIN","MANAGEMENT","LOGISTICS","SOURCING"))
        {
            alerts.addAll(db.query("""
                SELECT sh.id AS shipment_id,sh.reference,e.type,e.review_due,so.rfq_id
                FROM line_shipment_exceptions e
                JOIN line_shipments sh ON sh.id=e.shipment_id
                JOIN line_sales_orders so ON so.id=sh.sales_order_id
                WHERE e.status='OPEN' AND sh.status<>'CANCELLED'
                  AND e.review_due IS NOT NULL AND e.review_due<=?
                ORDER BY e.review_due ASC,e.id ASC LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("review_due",LocalDate.class);
                return new Alert("SHIPMENT_EXCEPTION",rs.getString("reference"),
                    "Open "+rs.getString("type").replace('_',' ')+
                    " case requires operational review",date,urgency(date,today),
                    "/workspace/shipments/line?shipmentId="+rs.getObject("shipment_id"));
            },end));
        }
        if(anyRole("ADMIN","MANAGEMENT","FINANCE"))
        {
            alerts.addAll(db.query("""
                SELECT reference,due_date FROM invoices
                WHERE status='ISSUED' AND due_date IS NOT NULL AND due_date <= ?
                ORDER BY due_date,id LIMIT 40
                """,(rs,i)->
                {
                LocalDate date=rs.getObject("due_date",LocalDate.class);
                return new Alert("INVOICE",rs.getString("reference"),
                    "Payment due",date,urgency(date,today),
                    "/workspace/enterprise/invoices");
            },end));
        }
        alerts.sort(Comparator.comparing(Alert::dueDate)
            .thenComparing(Alert::source).thenComparing(Alert::reference));
        List<Alert> limited=alerts.stream().limit(100).toList();
        return new Feed(limited,
            (int)limited.stream().filter(x->"OVERDUE".equals(x.urgency())).count(),
            (int)limited.stream().filter(x->"DUE_TODAY".equals(x.urgency())).count(),
            (int)limited.stream().filter(x->"UPCOMING".equals(x.urgency())).count(),
            "UTC");
    }
}
