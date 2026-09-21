package com.shl.operations.documents.commercial;

import java.sql.Date;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class QuotationDocumentRepository
{
    private final JdbcTemplate db;

    public QuotationDocumentRepository(JdbcTemplate db)
    {
        this.db = db;
    }

    public Optional<Map<String, Object>> findQuoteDetails(UUID quoteId)
    {
        List<Map<String, Object>> rows = db.queryForList("""
            SELECT q.id AS quote_id, q.rfq_id, q.version, q.currency, q.status,
                   q.valid_until, q.total_sell, q.created_by, q.reviewed_by, q.created_at,
                   r.reference AS rfq_reference, r.subject AS rfq_subject,
                   c.name AS customer_name, c.email AS customer_email, c.country AS customer_country
            FROM customer_line_quotes q
            JOIN rfqs r ON r.id = q.rfq_id
            JOIN customers c ON c.id = r.customer_id
            WHERE q.id = ?
            """, quoteId);

        return rows.stream().findFirst();
    }

    public List<Map<String, Object>> findQuoteLines(UUID quoteId)
    {
        return db.queryForList("""
            SELECT qli.id, qli.product_name, qli.unit, qli.quantity,
                   qli.sell_unit_price, qli.sell_total,
                   COALESCE(rli.line_number, 1) AS line_number,
                   rli.specifications
            FROM customer_line_quote_items qli
            LEFT JOIN rfq_line_items rli ON rli.id = qli.rfq_item_id
            WHERE qli.quote_id = ?
            ORDER BY line_number ASC
            """, quoteId);
    }
}
