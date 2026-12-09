INSERT INTO products (sku,name,description,price_minor,stock) VALUES
('NEX-001','Cloud Runner','Lightweight daily sneakers for platform builders.',899900,12),
('NEX-002','Signal Mug','A sturdy mug for incident reviews and calm mornings.',129900,24),
('NEX-003','Deploy Hoodie','Soft hoodie with a deliberately boring release cycle.',499900,8)
ON CONFLICT (sku) DO NOTHING;
