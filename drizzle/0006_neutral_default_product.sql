-- Replaces the branded default product with a neutral one, for both new and existing accounts.
-- A new row is inserted, orders are repointed, then the legacy row is dropped: the id is a
-- primary key referenced by customer_order, so it cannot be renamed in place under FK checks.
INSERT INTO product (id, owner_id, name, unit_label, servings_per_unit, price, active, created_at)
SELECT
	'default:' || p.owner_id,
	p.owner_id,
	CASE
		WHEN EXISTS (
			SELECT 1 FROM product q
			WHERE q.owner_id = p.owner_id AND lower(q.name) = lower('Produk utama')
		) THEN 'Produk utama ' || p.rowid
		ELSE 'Produk utama'
	END,
	p.unit_label,
	p.servings_per_unit,
	0,
	p.active,
	p.created_at
FROM product p
WHERE p.id = 'prod_roove:' || p.owner_id
	AND NOT EXISTS (
		SELECT 1 FROM product q
		WHERE q.owner_id = p.owner_id AND q.id = 'default:' || p.owner_id
	);
--> statement-breakpoint
UPDATE customer_order
SET product_id = 'default:' || owner_id
WHERE product_id = 'prod_roove:' || owner_id
	AND EXISTS (
		SELECT 1 FROM product q
		WHERE q.owner_id = customer_order.owner_id AND q.id = 'default:' || customer_order.owner_id
	);
--> statement-breakpoint
DELETE FROM product
WHERE id = 'prod_roove:' || owner_id
	AND EXISTS (
		SELECT 1 FROM product q
		WHERE q.owner_id = product.owner_id AND q.id = 'default:' || product.owner_id
	);
--> statement-breakpoint
DROP TRIGGER IF EXISTS crm_defaults_after_setting_insert;
--> statement-breakpoint
CREATE TRIGGER crm_defaults_after_setting_insert AFTER INSERT ON setting
BEGIN
	INSERT INTO product(id, owner_id, name, unit_label, servings_per_unit, price, active)
	VALUES ('default:' || NEW.owner_id, NEW.owner_id, 'Produk utama', 'sachet', 1, 0, 1);
	INSERT INTO message_template(owner_id, kind, body) VALUES
		(NEW.owner_id, 'reorder', 'Halo Kak {nama}, ini {cs}. Stok {produk} Kakak kira-kira tinggal beberapa hari lagi. Mau sekalian disiapkan order berikutnya supaya minumnya nggak terputus?'),
		(NEW.owner_id, 'retry', 'Halo Kak {nama}, {cs} lagi ya. Kemarin sempat tanya soal {produk}. Kalau mau lanjut order, kabari saja ya Kak.'),
		(NEW.owner_id, 'lead', 'Halo Kak {nama}, ini {cs}. Terima kasih sudah tertarik dengan {produk}. Ada yang bisa {cs} bantu jelaskan?'),
		(NEW.owner_id, 'winback', 'Halo Kak {nama}, apa kabar? Sudah lama nggak minum {produk} ya. Kalau mau mulai lagi, {cs} siap bantu.'),
		(NEW.owner_id, 'closing', 'Halo Kak {nama}, ini {cs}. Kemarin Kakak sempat tertarik dengan {produk}. Mau {cs} bantu siapkan ordernya sekarang?');
END;
