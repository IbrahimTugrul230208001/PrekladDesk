-- Sample seed data for Embassy Translator Registry (Registratúrny denník)
-- Uses anonymized fictional names and dummy phone numbers (safe for git).
-- Idempotent: safe to re-run without duplicating entries or documents.

PRAGMA foreign_keys = ON;

-- 2026 entries (260001..260017)
INSERT OR IGNORE INTO registry_entries (
  serial_number, date_received, sender_name, sender_details,
  date_sent_by_sender, processor, date_handed_over, date_completed,
  addressee, completion_method, registry_mark, archival_value, retention_period, notes
) VALUES
  (1, '2026-07-01', 'Zeynep Karahan', 'Ankara',
   '', '', '', '2026-07-03',
   '', 'Elden teslim', '555 010 11 22', 'A', '10', ''),
  (2, '2026-10-03', 'Emre Demirtaş', '',
   '', '', '', '2026-10-04',
   'Fatoş H. Edu Master', 'Kurye', '', '', '', ''),
  (3, '2026-10-02', 'Selin Aydın', '',
   '', '', '', '',
   'ONAT', '', '', '', '', ''),
  (4, '2026-10-02', 'Merve Yıldız', 'Konya',
   '', '', '', '',
   'ONAT', '', '', '', '', ''),
  (5, '2026-10-02', 'Kerem Arslan', 'Bayraklı/İzmir',
   '', '', '', '2026-10-05',
   'Burcu H. Çek İş', 'Elden teslim', '', '', '', ''),
  (6, '2026-10-02', 'Deniz Çelik', 'İzmir',
   '', '', '', '',
   'Burcu H.', '', '', '', '', ''),
  (7, '2026-10-02', 'Kaan Şahin', 'İstanbul',
   '2026-09-30', 'Jana Nováková', '2026-10-02', '2026-10-06',
   'Burcu H.', 'Posta', '', 'A', '10', 'Apostil kontrol edildi'),
  (8, '2026-10-02', 'Yusuf Kaya', 'Tekirdağ',
   '', '', '', '',
   'Burcu Hanım Çek İş', '', '', '', '', ''),
  (9, '2026-10-02', 'Bora Aksoy', 'Sincan',
   '', '', '', '',
   'Damla H. Imega', '', '', '', '', ''),
  (10, '2026-10-02', 'Arda Güneş', '06.04.2006',
   '', '', '', '',
   '', '', '555 010 90 12', '', '', ''),
  -- 2027 entries demonstrating YY0001 rollover (270001..270003) & repeat client
  (11, '2027-01-04', 'Zeynep Karahan', 'Ankara',
   '', '', '', '',
   'Fatoş H. Edu Master', '', '555 010 11 22', '', '', 'İkinci başvuru'),
  (12, '2027-01-05', 'Ece Korkmaz', 'Bursa',
   '', '', '', '',
   'ONAT', '', '555 010 44 55', '', '', '');

-- Linked numbered documents (Columns 5 & 6)
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260001, 'lise d.', 0 FROM registry_entries WHERE serial_number = 1;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260002, 'Adli sicil', 1 FROM registry_entries WHERE serial_number = 1;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260003, 'Banka', 2 FROM registry_entries WHERE serial_number = 1;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260004, 'Transkript', 3 FROM registry_entries WHERE serial_number = 1;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260005, 'Mezun belg.', 4 FROM registry_entries WHERE serial_number = 1;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260006, 'Banka', 0 FROM registry_entries WHERE serial_number = 2;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260007, 'Banka', 0 FROM registry_entries WHERE serial_number = 3;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260008, 'Yerleşim Yeri', 0 FROM registry_entries WHERE serial_number = 4;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260009, 'Evlenme kayıt ör.', 1 FROM registry_entries WHERE serial_number = 4;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260010, 'Banka', 0 FROM registry_entries WHERE serial_number = 5;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260011, 'lise d.', 1 FROM registry_entries WHERE serial_number = 5;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260012, 'lise d.', 0 FROM registry_entries WHERE serial_number = 6;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260013, 'Banka', 1 FROM registry_entries WHERE serial_number = 6;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260014, 'lise d.', 0 FROM registry_entries WHERE serial_number = 7;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260015, 'Banka', 1 FROM registry_entries WHERE serial_number = 7;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260016, 'Muvafakatname', 2 FROM registry_entries WHERE serial_number = 7;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260017, 'lise d.', 0 FROM registry_entries WHERE serial_number = 8;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260018, 'Banka', 1 FROM registry_entries WHERE serial_number = 8;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260019, 'Ap', 0 FROM registry_entries WHERE serial_number = 9;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260020, 'lise d.', 1 FROM registry_entries WHERE serial_number = 9;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260021, 'Banka', 2 FROM registry_entries WHERE serial_number = 9;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260022, 'Transkript', 3 FROM registry_entries WHERE serial_number = 9;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260023, 'Ap', 0 FROM registry_entries WHERE serial_number = 10;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260024, 'lise d.', 1 FROM registry_entries WHERE serial_number = 10;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 260025, 'Transkript', 2 FROM registry_entries WHERE serial_number = 10;

-- 2027 documents (YY0001 rollover)
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 270001, 'Adli sicil', 0 FROM registry_entries WHERE serial_number = 11;
INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 270002, 'Ap', 1 FROM registry_entries WHERE serial_number = 11;

INSERT OR IGNORE INTO entry_documents (entry_id, document_number, subject, sort_order)
SELECT id, 270003, 'Transkript', 0 FROM registry_entries WHERE serial_number = 12;
