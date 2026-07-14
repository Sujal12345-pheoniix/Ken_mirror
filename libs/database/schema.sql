-- ============================================================================
-- DUPLI DATABASE SCHEMA (PostgreSQL)
-- Optimized for Multi-Tenant Enterprise SaaS Application Simulation Platform
-- Supports CQRS indexing, DDD patterns, and large-scale analytical event streams
-- ============================================================================

-- Enable UUID extension for secure, non-sequential IDs
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- TENANTS & ROLES
-- ----------------------------------------------------------------------------

CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    domain VARCHAR(255) UNIQUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TYPE user_role AS ENUM ('super_admin', 'tenant_admin', 'author', 'learner');

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    role user_role NOT NULL DEFAULT 'learner',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- APPLICATION RECORDINGS & DISCOVERY
-- ----------------------------------------------------------------------------

CREATE TYPE crawler_status AS ENUM ('queued', 'discovering', 'crawling', 'understanding', 'completed', 'failed');

CREATE TABLE target_applications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    base_url TEXT NOT NULL,
    auth_config JSONB, -- Stores encrypted/hashed credential structures or login sequences
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE crawler_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    app_id UUID NOT NULL REFERENCES target_applications(id) ON DELETE CASCADE,
    status crawler_status NOT NULL DEFAULT 'queued',
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    pages_crawled_count INT DEFAULT 0,
    assets_downloaded_count INT DEFAULT 0,
    error_log TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- CAPTURED PAGES, ASSETS & ROUTING
-- ----------------------------------------------------------------------------

CREATE TABLE captured_pages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    app_id UUID NOT NULL REFERENCES target_applications(id) ON DELETE CASCADE,
    crawler_job_id UUID REFERENCES crawler_jobs(id) ON DELETE SET NULL,
    route VARCHAR(1024) NOT NULL,
    page_title VARCHAR(512),
    dom_snapshot_url TEXT NOT NULL, -- S3 URL to stored raw/cleaned DOM JSON
    layout_snapshot_url TEXT,       -- S3 URL to serialized responsive coordinates
    screenshot_url TEXT,            -- S3 URL to page image
    accessibility_tree JSONB,       -- Extracted AX tree for AI analysis
    meta_tags JSONB,                -- Captured meta and frameworks
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (app_id, route)
);

CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    app_id UUID NOT NULL REFERENCES target_applications(id) ON DELETE CASCADE,
    original_url TEXT NOT NULL,
    s3_path TEXT NOT NULL,
    content_type VARCHAR(100),
    checksum VARCHAR(64) NOT NULL, -- SHA-256 for deduplication
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (app_id, checksum)
);

CREATE TABLE page_assets (
    page_id UUID NOT NULL REFERENCES captured_pages(id) ON DELETE CASCADE,
    asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    PRIMARY KEY (page_id, asset_id)
);

-- Navigation Graph mapping transitions between routes
CREATE TABLE navigation_transitions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    app_id UUID NOT NULL REFERENCES target_applications(id) ON DELETE CASCADE,
    source_page_id UUID REFERENCES captured_pages(id) ON DELETE CASCADE,
    target_page_id UUID REFERENCES captured_pages(id) ON DELETE CASCADE,
    trigger_element_selector TEXT, -- CSS Selector of button/link causing transition
    trigger_action_type VARCHAR(50) DEFAULT 'click',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- COMPONENTS & AI CLASSIFICATION
-- ----------------------------------------------------------------------------

CREATE TABLE components (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    page_id UUID NOT NULL REFERENCES captured_pages(id) ON DELETE CASCADE,
    selector TEXT NOT NULL,          -- CSS path selector
    semantic_role VARCHAR(100) NOT NULL, -- e.g., 'submit_button', 'data_table', 'billing_form_input'
    label VARCHAR(255),
    placeholder TEXT,
    is_interactive BOOLEAN DEFAULT TRUE,
    ai_annotations JSONB,           -- Rich metadata from LLM component classifier
    bounding_box JSONB,             -- Coordinates: {x, y, width, height}
    validation_rules JSONB,         -- Regex patterns / required flags for inputs
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- SIMULATION STATES & DATA INTERCEPTORS
-- ----------------------------------------------------------------------------

CREATE TABLE simulation_environments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    app_id UUID NOT NULL REFERENCES target_applications(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    initial_state JSONB NOT NULL DEFAULT '{}', -- Local JSON storage representation (CRUD storage)
    api_intercept_rules JSONB NOT NULL DEFAULT '[]', -- Rules for URL mocking (e.g. GET /api/users -> return initial_state.users)
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- WORKFLOWS, PRACTICE GUIDES & ROLE-BASED TRAINING
-- ----------------------------------------------------------------------------

CREATE TABLE workflows (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    sim_env_id UUID NOT NULL REFERENCES simulation_environments(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    role VARCHAR(100),
    is_published BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE workflow_steps (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
    step_number INT NOT NULL,
    page_id UUID REFERENCES captured_pages(id) ON DELETE SET NULL,
    target_selector TEXT,
    action_type VARCHAR(50) NOT NULL, -- 'click', 'fill', 'select', 'verify'
    expected_value TEXT,
    instructions TEXT NOT NULL,       -- Bubble tool-tip instructions
    tooltip_position VARCHAR(50) DEFAULT 'bottom',
    is_optional BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (workflow_id, step_number)
);

-- ----------------------------------------------------------------------------
-- LEARNER SESSIONS & DETAILED ANALYTICS (CQRS/Event Sourcing Friendly)
-- ----------------------------------------------------------------------------

CREATE TABLE learner_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    workflow_id UUID REFERENCES workflows(id) ON DELETE SET NULL,
    sim_env_id UUID NOT NULL REFERENCES simulation_environments(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMP WITH TIME ZONE,
    current_step_number INT DEFAULT 1,
    status VARCHAR(50) NOT NULL DEFAULT 'active', -- 'active', 'completed', 'failed', 'abandoned'
    score DECIMAL(5,2),                           -- Assessment results percentage
    current_state JSONB NOT NULL DEFAULT '{}'     -- Active snapshot of learner's dynamic state
);

CREATE TABLE learner_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES learner_sessions(id) ON DELETE CASCADE,
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    event_type VARCHAR(100) NOT NULL, -- 'click', 'input', 'navigation', 'validation_error', 'step_complete', 'session_complete'
    selector TEXT,                     -- Target element selector if applicable
    payload JSONB,                    -- Rich contextual details (e.g. raw key input, time delta, cursor speed)
    is_correct BOOLEAN                 -- Assessment flag
);

-- ----------------------------------------------------------------------------
-- INDEXES FOR HIGH-CONCURRENCY QUERY OPTIMIZATION
-- ----------------------------------------------------------------------------

CREATE INDEX idx_users_tenant ON users(tenant_id);
CREATE INDEX idx_pages_app ON captured_pages(app_id);
CREATE INDEX idx_pages_route ON captured_pages(app_id, route);
CREATE INDEX idx_assets_checksum ON assets(checksum);
CREATE INDEX idx_components_page ON components(page_id);
CREATE INDEX idx_workflows_env ON workflows(sim_env_id);
CREATE INDEX idx_steps_workflow ON workflow_steps(workflow_id, step_number);
CREATE INDEX idx_sessions_user ON learner_sessions(user_id);
CREATE INDEX idx_events_session ON learner_events(session_id, timestamp);
