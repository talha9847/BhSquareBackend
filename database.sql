    CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(150) UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role VARCHAR(100) NOT NULL,
    role_id int,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE leads (
        id SERIAL PRIMARY KEY,
        customer_name VARCHAR(100) NOT NULL,
        contact_number VARCHAR(15) NOT NULL,
        site_visit_date DATE,
        source_id INTEGER,
        address TEXT,
        notes TEXT,
        status VARCHAR(20) DEFAULT 'pending',          -- pending, converted, delayed, cancelled
        installation_type VARCHAR(20) DEFAULT 'Residential', -- Residential, Commercial, Industrial

        panel_wattage NUMERIC(10,2),
        number_of_panels INTEGER,
        total_capacity NUMERIC(10,2) GENERATED ALWAYS AS (panel_wattage * number_of_panels) STORED,

        inverter_kw NUMERIC(10,2),                    -- inverter input in kilowatts
        number_of_inverters INTEGER,
        inverter_capacity NUMERIC(10,2) GENERATED ALWAYS AS (inverter_kw * number_of_inverters) STORED,

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE lead_sources (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        commercial_commission DECIMAL(10,2) DEFAULT 0,
        residential_commission DECIMAL(10,2) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    INSERT INTO lead_sources (source_name) VALUES
    ('Google'),
    ('Facebook'),
    ('Website'),
    ('Referral'),
    ('Walk-in'),
    ('Instagram'),
    ('LinkedIn');


    CREATE TABLE lead_delays (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER REFERENCES leads(id) ON DELETE CASCADE,
        next_visit_date DATE,
        note TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE stages (
        id SERIAL PRIMARY KEY,
        stage_name VARCHAR(50) NOT NULL UNIQUE,
        default_order INTEGER NOT NULL,
        description TEXT
    );


    INSERT INTO stages (id, stage_name, default_order, description) VALUES
    (1, 'Customer', 1, 'Lead converted to customer'),
    (2, 'Name Change', 2, 'Name change verification'),
    (3, 'Doc Collection', 3, 'Documents collection stage'),
    (4, 'Registration', 4, 'Customer registration stage'),
    (5, 'Loan', 5, 'Loan process stage'),
    (6, 'Kit Ready', 6, 'Kit ready stage'),
    (7, 'Dispatch', 7, 'Kit dispatched to customer'),
    (8, 'Fabrication', 8, 'Fabrication stage'),
    (9, 'Wiring', 9, 'Wiring stage'),
    (10, 'File Upload', 10, 'File upload stage'),
    (11, 'Inspection', 11, 'Inspection stage'),
    (12, 'Reedeem', 12, 'Reedem stage'),
    (13,'Disbursal',13, 'Disbursal Stage');



    CREATE TABLE customers (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER UNIQUE NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
        status VARCHAR(20) DEFAULT 'pending',
        name_change VARCHAR(20) DEFAULT 'not_used'  -- not_used, required, changed, unchanged
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP

    );


    CREATE TABLE customer_stages (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        stage_id INTEGER REFERENCES stages(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL DEFAULT 'not_used', -- pending, done, not_used
        note TEXT,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE lead_cancellations (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
        reason TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE customer_documents (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        consumer_number VARCHAR(50) UNIQUE NOT NULL,
        geo_coordinate VARCHAR(100),
        registration_number VARCHAR(50),
        sub_division VARCHAR(50),
        final_system_size VARCHAR(50),
        folder_id TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE customer_documents
    ADD COLUMN folder_id TEXT;


    CREATE TABLE customer_document_files (
        id SERIAL PRIMARY KEY,
        document_id INTEGER REFERENCES customer_documents(id) ON DELETE CASCADE,
        file_name VARCHAR(255) NOT NULL,
        file_url TEXT NOT NULL,
        is_got BOOLEAN DEFAULT TRUE
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE customer_registration (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER UNIQUE REFERENCES customers(id),
        application_number VARCHAR(50) UNIQUE,
        registration_date DATE     -- ✅ new column
        agreement_date DATE,
        inverter_qty INTEGER,
        panel_qty INTEGER,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    );


    CREATE TABLE panel_serials (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        serial_number VARCHAR(100) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE inverter_serials (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        serial_number VARCHAR(100) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE dispatch (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        driver_name VARCHAR(255) NOT NULL,
        vehicle VARCHAR(100),
        delivered BOOLEAN DEFAULT FALSE,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    alter table dispatch add column driver_id int REFERENCES drivers(id) on DELETE CASCADE
    alter table dispatch add column car_id int REFERENCES cars(id) on DELETE CASCADE



    CREATE TABLE file_generation (
        id SERIAL PRIMARY KEY,
        registration_id INTEGER NOT NULL UNIQUE REFERENCES customer_registration(id) ON DELETE CASCADE,
        cs_no VARCHAR(50),
        beneficiary_name VARCHAR(255),
        beneficiary_address TEXT,
        consumer_contact VARCHAR(50),
        application_number VARCHAR(50),
        consumer_number VARCHAR(50),
        registration_date DATE,
        agreement_date DATE,
        geo_location VARCHAR(255),
        subdivision VARCHAR(255),
        panel_brand VARCHAR(100),
        panel_capacity NUMERIC(10,2),
        panel_quantity INTEGER,
        system_capacity NUMERIC(10,2),
        inverter_brand VARCHAR(100),
        inverter_capacity NUMERIC(10,2),
        generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        file_path TEXT
    )




    CREATE TABLE name_change (
        id INT PRIMARY KEY AUTO_INCREMENT,
        customer_id INT NOT NULL,
        document_name VARCHAR(255) NOT NULL,
        document_url VARCHAR(500),
        is_got BOOLEAN DEFAULT TRUE
        UNIQUE (customer_id, document_name),
        generated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    );


    CREATE TABLE kit_ready (
        id SERIAL PRIMARY KEY,
        
        customer_id INT REFERENCES customers(id),
        
        -- Loan processing status:
        -- 'pending'         → not yet evaluated
        -- 'required'        → loan is needed
        -- 'completed'       → loan process finished
        -- 'not_applicable'  → loan not needed
        loan_status VARCHAR(20) CHECK (
            loan_status IN ('pending', 'required', 'completed', 'not_applicable')
        ),
        
        -- Overall record status:
        -- 'pending' → work in progress
        -- 'done'    → fully completed
        status VARCHAR(10) DEFAULT 'pending' CHECK (
            status IN ('pending', 'done')
        )

            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP

    );




    CREATE TABLE customer_loan (
        id SERIAL PRIMARY KEY,
        customer_id INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        bank_name VARCHAR(100) NOT NULL,
        is_applied BOOLEAN DEFAULT FALSE,
        estimated NUMERIC(12,2),
        loan_amount NUMERIC(12,2),
        interest_rate NUMERIC(5,2),
        bank_remarks TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE loan_docs (
        id SERIAL PRIMARY KEY,
        loan_id INT NOT NULL REFERENCES customer_loan(id) ON DELETE CASCADE,
        doc_name VARCHAR(255) NOT NULL,
        url TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT loan_doc_unique UNIQUE (loan_id, doc_name)
    );


    CREATE TABLE brands (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE inventory_table (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    brand_id INTEGER REFERENCES brands(id) ON DELETE SET NULL,
    category_id INT REFERENCES category(id) ON DELETE SET NULL
    qty INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE inventory_table
    ADD COLUMN category_id INT REFERENCES category(id) ON DELETE SET NULL;

    ALTER TABLE inventory_table
    ADD COLUMN tax NUMERIC(5,2) DEFAULT 0 CHECK (tax >= 0);
    ALTER TABLE inventory_table
    ADD COLUMN price NUMERIC(10,2) DEFAULT 0 CHECK (price >= 0);



    CREATE TABLE kit_items (
        id SERIAL PRIMARY KEY,

        kit_id INTEGER NOT NULL REFERENCES kit_ready(id) ON DELETE CASCADE,
        inventory_id INTEGER NOT NULL REFERENCES inventory_table(id) ON DELETE CASCADE,

        qty INTEGER NOT NULL CHECK (qty > 0),

        status VARCHAR(20) DEFAULT 'pending' CHECK (
            status IN ('pending', 'allocated')
        ),

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

        UNIQUE (kit_id, inventory_id)
    );


    CREATE TABLE fabricator (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,   
        commercial_commission DECIMAL(10,2) DEFAULT 0,
        residential_commission DECIMAL(10,2) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE fabrication (
        id SERIAL PRIMARY KEY,

        customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
        fabricator_id INTEGER REFERENCES fabricator(id) ON DELETE SET NULL,

        unused_pipes INTEGER DEFAULT 0 CHECK (unused_pipes >= 0),

        status VARCHAR(20) DEFAULT 'pending',

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE wiring (
        id SERIAL PRIMARY KEY,
        customer_id INTEGER UNIQUE REFERENCES customers(id) ON DELETE CASCADE,
        technician_id INTEGER REFERENCES technician(id) ON DELETE CASCADE,
        status VARCHAR(20) DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE wiring
    ADD COLUMN inventory_status VARCHAR(20) DEFAULT 'pending';



    CREATE TABLE technician (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE wire_inventory (
        id SERIAL PRIMARY KEY,
        brand_name VARCHAR(100) NOT NULL,
        wire_type VARCHAR(50) NOT NULL,
        color VARCHAR(50) NOT NULL,
        gauge NUMERIC(5,2) NOT NULL,   -- e.g. 1.5, 2.5, 4.00
        stock INTEGER DEFAULT 0,    -- current quantity in inventory
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT unique_wire UNIQUE (brand_name, wire_type, color, gauge)
    )
    ALTER TABLE wire_inventory
    ADD COLUMN price NUMERIC(10,2) DEFAULT 0 CHECK (price >= 0),
    ADD COLUMN tax NUMERIC(5,2) DEFAULT 0 CHECK (tax >= 0);




    CREATE TABLE drivers (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        mobile VARCHAR(15) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE cars (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        number VARCHAR(50) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE wiring_items (
        id SERIAL PRIMARY KEY,
        wiring_id INTEGER REFERENCES wiring(id) ON DELETE CASCADE,
        wire_inventory_id INTEGER REFERENCES wire_inventory(id) ON DELETE CASCADE,
        qty INTEGER NOT NULL CHECK (qty > 0),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (wiring_id, wire_inventory_id)
    )

    CREATE TABLE wiring_docs (
        id SERIAL PRIMARY KEY,
        wiring_id INTEGER REFERENCES wiring(id) ON DELETE CASCADE,
        doc_name VARCHAR(255) NOT NULL,
        doc_link TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (wiring_id, doc_name)
    );



    CREATE TABLE final_stage (
        id SERIAL PRIMARY KEY,

        customer_id INTEGER NOT NULL
            REFERENCES customers(id) ON DELETE CASCADE,
    supervisor_id INTEGER REFERENCES supervisor(id),
        file_approved BOOLEAN DEFAULT FALSE,
        file_uploaded BOOLEAN DEFAULT FALSE,
        inspection BOOLEAN DEFAULT FALSE,
        redeem BOOLEAN DEFAULT FALSE,
        disbursal BOOLEAN DEFAULT FALSE,
        status varchar(20) default 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE pages (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100),
        url varchar(50)
    );
    INSERT INTO pages (name,url) VALUES
    ('name_change','namechange'),
    ('doc_collect','documentcollection'),
    ('loan_docs','loanstep');

    CREATE TABLE permission (
        id SERIAL PRIMARY KEY,
        source_id INTEGER,
        customer_id INTEGER REFERENCES customers(id),
        page_id INTEGER REFERENCES pages(id),
        is_permitted BOOLEAN DEFAULT TRUE
    );



    CREATE TABLE web_leads ( 
        id SERIAL PRIMARY KEY,

        name VARCHAR(100) NOT NULL,
        mobile VARCHAR(15) NOT NULL,
        address TEXT,

        status VARCHAR(20) DEFAULT 'pending',

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE commission (
        id SERIAL PRIMARY KEY,
        customer_id INT REFERENCES customers(id),
        source_id INT REFERENCES lead_sources(id),
        total_kw DECIMAL(10,2),
        type VARCHAR(50), -- e.g. 'commercial' or 'residential'
        commission DECIMAL(10,2),
        status VARCHAR(50), -- e.g. 'pending', 'paid'
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE supervisor_commission (
        id SERIAL PRIMARY KEY,

        supervisor_id INT NOT NULL
            REFERENCES supervisor(id) ON DELETE CASCADE,

        customer_id INT
            REFERENCES customers(id) ON DELETE CASCADE,

        total_kw DECIMAL(10,2),

        type VARCHAR(50), -- 'commercial' or 'residential'

        commission DECIMAL(10,2),

        status VARCHAR(50) DEFAULT 'pending', -- 'pending', 'paid'

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE unused_inventory (
        id SERIAL PRIMARY KEY,

        customer_id INTEGER NOT NULL REFERENCES customers(id),
        kit_item_id INTEGER NOT NULL REFERENCES kit_items(id),
        inventory_id INTEGER NOT NULL REFERENCES inventory_table(id),

        unused_qty INTEGER NOT NULL DEFAULT 0 CHECK (unused_qty >= 0),

        status VARCHAR(20) NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );


    CREATE TABLE cost (
        id SERIAL PRIMARY KEY,

        customer_id INTEGER UNIQUE NOT NULL 
            REFERENCES customers(id) ON DELETE CASCADE,

        kit_cost NUMERIC(12,2) DEFAULT 0 CHECK (kit_cost >= 0),
        wire_cost NUMERIC(12,2) DEFAULT 0 CHECK (wire_cost >= 0),
        extra_cost NUMERIC(12,2) DEFAULT 0 CHECK (extra_cost >= 0),
        commission_cost NUMERIC(12,2) DEFAULT 0 CHECK (commission_cost >= 0),
        fabricator_commission NUMERIC(12,2) DEFAULT 0 CHECK (fabricator_commission >= 0),
        supervisor_commission NUMERIC(12,2) DEFAULT 0 CHECK (supervisor_commission >= 0),

        total_cost NUMERIC(12,2) 
            GENERATED ALWAYS AS (kit_cost + wire_cost + extra_cost) STORED,

        remarks TEXT,

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE supervisor (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        commercial_commission DECIMAL(10,2) DEFAULT 0,
        residential_commission DECIMAL(10,2) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE fabricator_commission ( 
        id SERIAL PRIMARY KEY,

        customer_id INT UNIQUE
            REFERENCES customers(id) ON DELETE CASCADE,

        fabricator_id INT
            REFERENCES fabricator(id) ON DELETE CASCADE,

        total_kw DECIMAL(10,2),

        commission DECIMAL(10,2),

        status VARCHAR(50) DEFAULT 'pending', -- pending, approved, paid

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );



    CREATE TABLE completion (
        id SERIAL PRIMARY KEY,

        customer_id INTEGER NOT NULL
            REFERENCES customers(id) ON DELETE CASCADE,

        lead_id INTEGER NOT NULL
            REFERENCES leads(id) ,

        days INTEGER DEFAULT 0 CHECK (days >= 0),

        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

CREATE TABLE backup (
    id SERIAL PRIMARY KEY,
    backup_datetime TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    file_url TEXT NOT NULL
); 
    TRUNCATE TABLE
    users,
    leads,
    lead_sources,
    lead_delays,
    customers,
    customer_stages,
    lead_cancellations,
    customer_documents,
    customer_document_files,
    customer_registration,
    panel_serials,
    inverter_serials,
    dispatch,
    file_generation,
    name_change,
    kit_ready,
    customer_loan,
    loan_docs,
    brands,
    kit_items,
    fabricator,
    fabrication,
    wiring,
    wire_inventory,
    drivers,
    cars,
    wiring_items,
    wiring_docs,
    final_stage,
    web_leads,
    commission,
    supervisor_commission,
    unused_inventory,
    cost,
    technician,
    supervisor,
    fabricator_commission,
    completion
    RESTART IDENTITY CASCADE;






ALTER TABLE inventory_table ADD COLUMN wattage INTEGER DEFAULT 0;





CREATE TABLE estimation_type (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL
);

INSERT INTO estimation_type (name)
VALUES
    ('Structure'),
    ('System'),
    ('Wiring'),
    ('Documentation'),
    ('File Charge');

CREATE TABLE estimation (
    id SERIAL PRIMARY KEY,
    type_id INTEGER NOT NULL,
    name VARCHAR(255) NOT NULL,
    qty NUMERIC(10, 2) NOT NULL,
    price NUMERIC(12, 2) NOT NULL,

    CONSTRAINT fk_estimation_type
        FOREIGN KEY (type_id)
        REFERENCES estimation_type(id)
);

ALTER TABLE estimation
ADD COLUMN gst NUMERIC(5,2) NOT NULL DEFAULT 0
CHECK (gst >= 0 AND gst <= 100);

INSERT INTO estimation (type_id, name, qty, price, gst)
VALUES (1, '40*60', 0, 50, 18);
INSERT INTO estimation (type_id, name, qty, price, gst)
VALUES (1, 'J Bolt', 0, 50, 18);


CREATE TABLE inverter (
    id SERIAL PRIMARY KEY,
    kw NUMERIC(10, 2) NOT NULL,
    price NUMERIC(12, 2) NOT NULL
);

INSERT INTO inverter (kw, price)
VALUES
    (3.00, 45000.00),
    (5.00, 65000.00),
    (7.50, 90000.00),
    (10.00, 120000.00);


ALTER TABLE customer_registration
ADD COLUMN panel_brand_id INT REFERENCES brands(id);


ALTER TABLE customer_registration
ADD COLUMN inverter_brand_id INT REFERENCES brands(id);






ALTER TABLE kit_items
ADD COLUMN partial_dispatched_qty INTEGER NOT NULL DEFAULT 0;

ALTER TABLE kit_items
ADD CONSTRAINT kit_items_qty_dispatch_check
CHECK (partial_dispatched_qty >= 0 AND partial_dispatched_qty <= qty);



    CREATE TABLE agency (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL)
	


CREATE TABLE agency_inventory (
    id SERIAL PRIMARY KEY,
    agency_id INTEGER NOT NULL REFERENCES agency(id) ON DELETE CASCADE,
    inventory_id INTEGER NOT NULL REFERENCES inventory_table(id) ON DELETE CASCADE,
    qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
    note VARCHAR(500),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);






-- LEGACY: Baileys is no longer used. WhatsApp is sent through Pabbly.
-- These tables are kept only so existing session data is not lost.
-- After confirming everything works, you can drop them:
--   DROP TABLE baileys_auth_keys;
--   DROP TABLE baileys_sessions;

CREATE TABLE baileys_sessions (
    id BIGSERIAL PRIMARY KEY,
    session_id VARCHAR(150) UNIQUE NOT NULL,
    creds JSONB NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE baileys_auth_keys (
    id BIGSERIAL PRIMARY KEY,
    session_id VARCHAR(150) NOT NULL,
    key_type VARCHAR(100) NOT NULL,
    key_id VARCHAR(255) NOT NULL,
    key_data JSONB,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT fk_baileys_session
        FOREIGN KEY (session_id)
        REFERENCES baileys_sessions(session_id)
        ON DELETE CASCADE,

    CONSTRAINT unique_baileys_key
        UNIQUE (session_id, key_type, key_id)
);

CREATE INDEX idx_baileys_session
ON baileys_auth_keys(session_id);


ALTER TABLE leads
  ADD COLUMN estimation_sent BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN site_visited    BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE leads
    ADD COLUMN loan_required BOOLEAN DEFAULT FALSE;

CREATE TABLE follow_up_templates (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        VARCHAR(100) NOT NULL UNIQUE,
  type        VARCHAR(20) NOT NULL DEFAULT 'simple'
              CHECK (type IN ('simple','good','warm','promo','visit','payment')),
  message     TEXT NOT NULL,
  -- If set, scheduled follow-ups use this approved Pabbly/WhatsApp template
  -- instead of free-form text (required outside the 24-hour window).
  pabbly_template_name     VARCHAR(120) NULL,
  pabbly_header_image_url  TEXT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE follow_up_templates
  ADD COLUMN IF NOT EXISTS pabbly_template_name    VARCHAR(120),
  ADD COLUMN IF NOT EXISTS pabbly_header_image_url TEXT;

CREATE INDEX idx_follow_up_templates_type ON follow_up_templates (type);





-- 1. Make sure the target tables exist (adjust names to your actual schema)
--    leads(id) must exist. Templates: reuse your existing table.
--    Rename your existing table OR point the FK at it. I'll point at follow_up_templates.

CREATE TABLE IF NOT EXISTS whatsapp_followups (
  id                    BIGSERIAL PRIMARY KEY,
  -- who
  lead_id               BIGINT NOT NULL,
  whatsapp_number       VARCHAR(20) NOT NULL,          -- digits only, with country code
  -- what
  template_id           INTEGER NULL,                  -- matches follow_up_templates.id
  template_name         VARCHAR(120) NULL,             -- snapshot
  pabbly_template       JSONB NULL,                    -- approved Chatflow send options
  message               TEXT NOT NULL,                 -- FINAL rendered text
  -- when (all UTC)
  scheduled_at          TIMESTAMP NOT NULL,            -- user's chosen time — never mutated
  run_at                TIMESTAMP NOT NULL,            -- next attempt
  timezone              VARCHAR(40) NOT NULL DEFAULT 'Asia/Kolkata',
  -- lifecycle
  status                VARCHAR(12) NOT NULL DEFAULT 'scheduled'
                        CHECK (status IN ('scheduled','processing','sent','failed','cancelled')),
  attempts              SMALLINT NOT NULL DEFAULT 0,
  max_attempts          SMALLINT NOT NULL DEFAULT 3,
  -- outcome
  sent_at               TIMESTAMP NULL,
  failed_at             TIMESTAMP NULL,
  cancelled_at          TIMESTAMP NULL,
  last_error            TEXT NULL,
  provider_message_id   VARCHAR(120) NULL,
  provider_payload      JSONB NULL,
  -- worker coordination
  locked_by             VARCHAR(64) NULL,
  locked_at             TIMESTAMP NULL,
  -- audit / dedupe
  idempotency_key       UUID NOT NULL,
  created_by            BIGINT NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMP NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_followup_idem UNIQUE (idempotency_key),
  CONSTRAINT fk_followup_lead
    FOREIGN KEY (lead_id) REFERENCES leads (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_followup_template
    FOREIGN KEY (template_id) REFERENCES follow_up_templates (id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_followup_phone
    CHECK (whatsapp_number ~ '^[1-9][0-9]{7,14}$'),
  CONSTRAINT chk_followup_attempts
    CHECK (attempts <= max_attempts)
);

-- hot-path indexes
CREATE INDEX idx_due          ON whatsapp_followups (status, run_at);
CREATE INDEX idx_lead         ON whatsapp_followups (lead_id, status, scheduled_at);
CREATE INDEX idx_number       ON whatsapp_followups (whatsapp_number, scheduled_at);
CREATE INDEX idx_provider     ON whatsapp_followups (provider_message_id);

-- updated_at trigger (Postgres has no ON UPDATE CURRENT_TIMESTAMP)
CREATE OR REPLACE FUNCTION trg_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_updated_at_whatsapp_followups
BEFORE UPDATE ON whatsapp_followups
FOR EACH ROW EXECUTE FUNCTION trg_set_updated_at();


CREATE TABLE IF NOT EXISTS whatsapp_followup_logs (
  id              BIGSERIAL PRIMARY KEY,
  followup_id     BIGINT NOT NULL,
  attempt_no      SMALLINT NOT NULL,
  status          VARCHAR(8) NOT NULL CHECK (status IN ('success','failed')),
  http_status     SMALLINT NULL,
  error_message   TEXT NULL,
  response_body   JSONB NULL,
  duration_ms     INTEGER NULL,
  created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attempt UNIQUE (followup_id, attempt_no),
  CONSTRAINT fk_log_followup
    FOREIGN KEY (followup_id) REFERENCES whatsapp_followups (id)
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX idx_log_followup ON whatsapp_followup_logs (followup_id, created_at);


CREATE TABLE site_supervisor (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);







CREATE TABLE blog_categories (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    slug VARCHAR(120) NOT NULL UNIQUE,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);



CREATE TABLE blog_posts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_id BIGINT REFERENCES blog_categories(id)
        ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    slug VARCHAR(255) NOT NULL UNIQUE,
    author_name VARCHAR(150) NOT NULL,
    author_role VARCHAR(150),
    author_initials VARCHAR(10),
    excerpt TEXT,
    intro TEXT,
    featured_image TEXT,
    image_alt TEXT,
    read_time INT DEFAULT 5,
    is_featured BOOLEAN DEFAULT FALSE,
    is_recommended BOOLEAN DEFAULT FALSE,
    status VARCHAR(20) DEFAULT 'draft'
        CHECK (status IN ('draft', 'published', 'archived')),
    published_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE blog_sections (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    blog_id BIGINT NOT NULL REFERENCES blog_posts(id)
        ON DELETE CASCADE,
    heading VARCHAR(255) NOT NULL,
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE blog_section_contents (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    section_id BIGINT NOT NULL REFERENCES blog_sections(id)
        ON DELETE CASCADE,
    content TEXT NOT NULL,
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE blog_tags (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE,
    slug VARCHAR(120) NOT NULL UNIQUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE blog_post_tags (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    blog_id BIGINT NOT NULL REFERENCES blog_posts(id)
        ON DELETE CASCADE,
    tag_id BIGINT NOT NULL REFERENCES blog_tags(id)
        ON DELETE CASCADE,
    UNIQUE (blog_id, tag_id)
);

CREATE TABLE blog_takeaways (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    blog_id BIGINT NOT NULL REFERENCES blog_posts(id)
        ON DELETE CASCADE,
    content TEXT NOT NULL,
    sort_order INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE blog_quotes (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    blog_id BIGINT NOT NULL UNIQUE REFERENCES blog_posts(id)
        ON DELETE CASCADE,
    quote_text TEXT NOT NULL,
    quote_author VARCHAR(150),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Blog posts
CREATE INDEX idx_blog_posts_category
ON blog_posts(category_id);

CREATE INDEX idx_blog_posts_status
ON blog_posts(status);

CREATE INDEX idx_blog_posts_published
ON blog_posts(published_at DESC);

CREATE INDEX idx_blog_posts_featured
ON blog_posts(is_featured);

CREATE INDEX idx_blog_posts_recommended
ON blog_posts(is_recommended);

-- Blog sections
CREATE INDEX idx_blog_sections_blog
ON blog_sections(blog_id, sort_order);

-- Section contents
CREATE INDEX idx_blog_contents_section
ON blog_section_contents(section_id, sort_order);

-- Tags
CREATE INDEX idx_blog_post_tags_blog
ON blog_post_tags(blog_id);

CREATE INDEX idx_blog_post_tags_tag
ON blog_post_tags(tag_id);

-- Takeaways
CREATE INDEX idx_blog_takeaways_blog
ON blog_takeaways(blog_id, sort_order);





CREATE TABLE phase_type (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
);

INSERT INTO phase_type (name)
VALUES ('Residential 1 phase');

ALTER TABLE estimation
ADD COLUMN phase_type_id INTEGER;

UPDATE estimation
SET phase_type_id = 1;

ALTER TABLE estimation
ADD CONSTRAINT fk_estimation_phase_type
FOREIGN KEY (phase_type_id)
REFERENCES phase_type(id);



ALTER TABLE estimation
ADD CONSTRAINT unique_estimation_type_name_phase
UNIQUE (type_id, name, phase_type_id);




ALTER TABLE dispatch
ADD COLUMN date DATE DEFAULT CURRENT_DATE;

ALTER TABLE fabrication
ADD COLUMN date DATE DEFAULT CURRENT_DATE;



ALTER TABLE leads
ADD COLUMN lead_temperature VARCHAR(10) NOT NULL DEFAULT 'warm';

ALTER TABLE leads
ADD CONSTRAINT chk_lead_temperature
CHECK (lead_temperature IN ('hot', 'warm', 'cold'));