-- HOMLYO SQLite Database Schema
-- Schema only; no records included.

CREATE INDEX "accounts_lo_email_f32d13_idx" ON "accounts_loginattempt" ("email", "created_at" DESC);

CREATE INDEX "accounts_lo_ip_f55ee4_idx" ON "accounts_loginattempt" ("ip", "created_at" DESC);

CREATE INDEX "accounts_loginattempt_created_at_05e871bc" ON "accounts_loginattempt" ("created_at");

CREATE INDEX "accounts_loginattempt_email_86be5ba6" ON "accounts_loginattempt" ("email");

CREATE INDEX "accounts_loginattempt_ip_8314f9d2" ON "accounts_loginattempt" ("ip");

CREATE INDEX "accounts_loginattempt_user_id_82a41308" ON "accounts_loginattempt" ("user_id");

CREATE INDEX "accounts_ot_target__3595e1_idx" ON "accounts_otpverification" ("target_phone", "created_at" DESC);

CREATE INDEX "accounts_ot_user_id_f04a1d_idx" ON "accounts_otpverification" ("user_id", "purpose", "created_at" DESC);

CREATE INDEX "accounts_otpverification_user_id_b036466a" ON "accounts_otpverification" ("user_id");

CREATE INDEX "accounts_passwordresettoken_user_id_2789bc5c" ON "accounts_passwordresettoken" ("user_id");

CREATE INDEX "accounts_user_groups_group_id_bd11a704" ON "accounts_user_groups" ("group_id");

CREATE INDEX "accounts_user_groups_user_id_52b62117" ON "accounts_user_groups" ("user_id");

CREATE UNIQUE INDEX "accounts_user_groups_user_id_group_id_59c0b32f_uniq" ON "accounts_user_groups" ("user_id", "group_id");

CREATE INDEX "accounts_user_user_permissions_permission_id_113bb443" ON "accounts_user_user_permissions" ("permission_id");

CREATE INDEX "accounts_user_user_permissions_user_id_e4f0a161" ON "accounts_user_user_permissions" ("user_id");

CREATE UNIQUE INDEX "accounts_user_user_permissions_user_id_permission_id_2ab516c2_uniq" ON "accounts_user_user_permissions" ("user_id", "permission_id");

CREATE INDEX "auth_group_permissions_group_id_b120cbf9" ON "auth_group_permissions" ("group_id");

CREATE UNIQUE INDEX "auth_group_permissions_group_id_permission_id_0cd325b0_uniq" ON "auth_group_permissions" ("group_id", "permission_id");

CREATE INDEX "auth_group_permissions_permission_id_84c5c92e" ON "auth_group_permissions" ("permission_id");

CREATE INDEX "auth_permission_content_type_id_2f476e4b" ON "auth_permission" ("content_type_id");

CREATE UNIQUE INDEX "auth_permission_content_type_id_codename_01ab375a_uniq" ON "auth_permission" ("content_type_id", "codename");

CREATE INDEX "dashboard_inspection_security_id_03908a56" ON "dashboard_inspection" ("security_id");

CREATE INDEX "dashboard_notification_user_id_e4f6848c" ON "dashboard_notification" ("user_id");

CREATE INDEX "dashboard_propertysecurity_plan_id_6da246d2" ON "dashboard_propertysecurity" ("plan_id");

CREATE INDEX "dashboard_propertysecurity_user_id_4b4ce089" ON "dashboard_propertysecurity" ("user_id");

CREATE INDEX "dashboard_savedproperty_user_id_79dda47d" ON "dashboard_savedproperty" ("user_id");

CREATE INDEX "dashboard_securityorder_security_id_29347e2a" ON "dashboard_securityorder" ("security_id");

CREATE INDEX "dashboard_securityorder_user_id_494e9739" ON "dashboard_securityorder" ("user_id");

CREATE INDEX "django_admin_log_content_type_id_c4bce8eb" ON "django_admin_log" ("content_type_id");

CREATE INDEX "django_admin_log_user_id_c564eba6" ON "django_admin_log" ("user_id");

CREATE UNIQUE INDEX "django_content_type_app_label_model_76bd3d3b_uniq" ON "django_content_type" ("app_label", "model");

CREATE INDEX "django_session_expire_date_a5c62663" ON "django_session" ("expire_date");

CREATE INDEX "emails_emai_event_6dabfb_idx" ON "emails_emaillog" ("event", "created_at" DESC);

CREATE INDEX "emails_emai_recipie_8395a9_idx" ON "emails_emaillog" ("recipient", "created_at" DESC);

CREATE INDEX "emails_outb_status_307c50_idx" ON "emails_outboundemail" ("status", "next_attempt_at");

CREATE INDEX "emails_outboundemail_next_attempt_at_80ea1185" ON "emails_outboundemail" ("next_attempt_at");

CREATE INDEX "memberships_membershipcheckout_membership_id_68b743b5" ON "memberships_membershipcheckout" ("membership_id");

CREATE INDEX "memberships_membershipcheckout_plan_id_9cd13e41" ON "memberships_membershipcheckout" ("plan_id");

CREATE INDEX "memberships_membershipcheckout_user_id_6ffff4f2" ON "memberships_membershipcheckout" ("user_id");

CREATE INDEX "memberships_status_e140fc_idx" ON "memberships_membershipcheckout" ("status", "reminder_stage");

CREATE INDEX "memberships_user_id_1b5292_idx" ON "memberships_usermembership" ("user_id", "status");

CREATE INDEX "memberships_user_id_3c46f7_idx" ON "memberships_membershipcheckout" ("user_id", "created_at" DESC);

CREATE INDEX "memberships_user_id_9cf1d6_idx" ON "memberships_usermembership" ("user_id", "created_at" DESC);

CREATE INDEX "memberships_usermembership_plan_id_ebd9f352" ON "memberships_usermembership" ("plan_id");

CREATE INDEX "memberships_usermembership_user_id_a2d042c1" ON "memberships_usermembership" ("user_id");

CREATE UNIQUE INDEX "one_active_refund_per_payment" ON "payments_paymentrefund" ("transaction_id") WHERE NOT ("status" = 'failed');

CREATE UNIQUE INDEX "one_capture_per_membership_checkout" ON "payments_paymenttransaction" ("membership_checkout_id") WHERE "status" = 'captured';

CREATE UNIQUE INDEX "one_capture_per_order" ON "payments_paymenttransaction" ("order_id") WHERE "status" = 'captured';

CREATE INDEX "payments_pa_order_i_ed562a_idx" ON "payments_paymenttransaction" ("order_id", "status");

CREATE INDEX "payments_pa_user_id_3e0999_idx" ON "payments_paymenttransaction" ("user_id", "created_at" DESC);

CREATE INDEX "payments_paymentrefund_provider_refund_id_35d680fd" ON "payments_paymentrefund" ("provider_refund_id");

CREATE INDEX "payments_paymentrefund_requested_by_id_ecdb5926" ON "payments_paymentrefund" ("requested_by_id");

CREATE INDEX "payments_paymentrefund_transaction_id_68e168f2" ON "payments_paymentrefund" ("transaction_id");

CREATE INDEX "payments_paymentrefund_user_id_1df7f6da" ON "payments_paymentrefund" ("user_id");

CREATE INDEX "payments_paymenttransaction_membership_checkout_id_71bbb30d" ON "payments_paymenttransaction" ("membership_checkout_id");

CREATE INDEX "payments_paymenttransaction_order_id_543b42e1" ON "payments_paymenttransaction" ("order_id");

CREATE INDEX "payments_paymenttransaction_provider_order_id_9f2b9872" ON "payments_paymenttransaction" ("provider_order_id");

CREATE INDEX "payments_paymenttransaction_provider_payment_id_c52d8f2e" ON "payments_paymenttransaction" ("provider_payment_id");

CREATE INDEX "payments_paymenttransaction_user_id_9cfbba6e" ON "payments_paymenttransaction" ("user_id");

CREATE INDEX "properties__is_veri_869486_idx" ON "properties_property" ("is_verified", "created_at" DESC);

CREATE INDEX "properties__owner_i_282fb5_idx" ON "properties_property" ("owner_id", "created_at" DESC);

CREATE INDEX "properties__pincode_74e2ab_idx" ON "properties_property" ("pincode");

CREATE INDEX "properties__propert_0afd1f_idx" ON "properties_propertydocument" ("property_id", "created_at");

CREATE INDEX "properties__purpose_06ff22_idx" ON "properties_property" ("purpose", "created_at" DESC);

CREATE INDEX "properties__state_ad2829_idx" ON "properties_property" ("state", "created_at" DESC);

CREATE INDEX "properties__verific_060ad3_idx" ON "properties_property" ("verification_status");

CREATE INDEX "properties_property_owner_id_6700dc90" ON "properties_property" ("owner_id");

CREATE INDEX "properties_propertydocument_property_id_37913360" ON "properties_propertydocument" ("property_id");

CREATE INDEX "security_se_propert_3aae6b_idx" ON "security_securityorder" ("property_id");

CREATE INDEX "security_se_propert_d89df3_idx" ON "security_securityassessment" ("property_id");

CREATE INDEX "security_se_user_id_7b7dc2_idx" ON "security_securityassessment" ("user_id", "created_at" DESC);

CREATE INDEX "security_se_user_id_8abcc3_idx" ON "security_securityorder" ("user_id", "created_at" DESC);

CREATE INDEX "security_securityassessment_recommended_plan_id_0df688ff" ON "security_securityassessment" ("recommended_plan_id");

CREATE INDEX "security_securityassessment_user_id_d49620d0" ON "security_securityassessment" ("user_id");

CREATE INDEX "security_securityorder_plan_id_431c5fb5" ON "security_securityorder" ("plan_id");

CREATE INDEX "security_securityorder_user_id_1012190a" ON "security_securityorder" ("user_id");

CREATE INDEX "security_securityvisit_executive_id_18d5da92" ON "security_securityvisit" ("executive_id");

CREATE INDEX "security_securityvisit_security_order_id_5b944583" ON "security_securityvisit" ("security_order_id");

CREATE INDEX "security_securityvisitphoto_uploaded_by_id_0def1a63" ON "security_securityvisitphoto" ("uploaded_by_id");

CREATE INDEX "security_securityvisitphoto_visit_id_d84c9e00" ON "security_securityvisitphoto" ("visit_id");

CREATE INDEX "token_blacklist_outstandingtoken_user_id_83bc629a" ON "token_blacklist_outstandingtoken" ("user_id");

CREATE TABLE "accounts_loginattempt" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "email" varchar(254) NOT NULL, "successful" bool NOT NULL, "ip" varchar(64) NOT NULL, "user_agent" varchar(256) NOT NULL, "created_at" datetime NOT NULL, "user_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "accounts_otpverification" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "created_at" datetime NOT NULL, "expires_at" datetime NOT NULL, "is_verified" bool NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "attempts" smallint unsigned NOT NULL CHECK ("attempts" >= 0), "code_hash" varchar(128) NOT NULL, "consumed_at" datetime NULL, "purpose" varchar(20) NOT NULL, "target_email" varchar(254) NOT NULL, "channel" varchar(8) NOT NULL, "target_phone" varchar(20) NOT NULL);

CREATE TABLE "accounts_passwordresettoken" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "token_hash" varchar(128) NOT NULL UNIQUE, "created_at" datetime NOT NULL, "expires_at" datetime NOT NULL, "used_at" datetime NULL, "requested_ip" varchar(64) NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "accounts_user" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "password" varchar(128) NOT NULL, "last_login" datetime NULL, "is_superuser" bool NOT NULL, "username" varchar(150) NOT NULL UNIQUE, "first_name" varchar(150) NOT NULL, "last_name" varchar(150) NOT NULL, "is_staff" bool NOT NULL, "is_active" bool NOT NULL, "date_joined" datetime NOT NULL, "email" varchar(254) NOT NULL UNIQUE, "role" varchar(30) NOT NULL, "is_verified" bool NOT NULL, "name" varchar(150) NOT NULL, "email_verified" bool NOT NULL, "email_verified_at" datetime NULL, "phone_country" varchar(2) NOT NULL, "phone_verified" bool NOT NULL, "phone_verified_at" datetime NULL, "timezone" varchar(64) NOT NULL, "mobile" varchar(20) NULL UNIQUE);

CREATE TABLE "accounts_user_groups" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "group_id" integer NOT NULL REFERENCES "auth_group" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "accounts_user_user_permissions" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "permission_id" integer NOT NULL REFERENCES "auth_permission" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "auth_group" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "name" varchar(150) NOT NULL UNIQUE);

CREATE TABLE "auth_group_permissions" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "group_id" integer NOT NULL REFERENCES "auth_group" ("id") DEFERRABLE INITIALLY DEFERRED, "permission_id" integer NOT NULL REFERENCES "auth_permission" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "auth_permission" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "content_type_id" integer NOT NULL REFERENCES "django_content_type" ("id") DEFERRABLE INITIALLY DEFERRED, "codename" varchar(100) NOT NULL, "name" varchar(255) NOT NULL);

CREATE TABLE "dashboard_enquiry" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "full_name" varchar(150) NOT NULL, "phone" varchar(20) NOT NULL, "email" varchar(254) NOT NULL, "interest" varchar(40) NOT NULL, "message" text NOT NULL, "status" varchar(20) NOT NULL, "source_ip" varchar(64) NOT NULL, "created_at" datetime NOT NULL);

CREATE TABLE "dashboard_inspection" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "inspection_date" date NOT NULL, "inspection_time" time NOT NULL, "security_executive" varchar(150) NOT NULL, "status" varchar(20) NOT NULL, "notes" text NOT NULL, "photos" text NOT NULL CHECK ((JSON_VALID("photos") OR "photos" IS NULL)), "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "security_id" bigint NOT NULL REFERENCES "dashboard_propertysecurity" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "dashboard_notification" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "title" varchar(200) NOT NULL, "message" text NOT NULL, "notification_type" varchar(30) NOT NULL, "is_read" bool NOT NULL, "created_at" datetime NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "dashboard_propertysecurity" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "property_id" integer unsigned NOT NULL CHECK ("property_id" >= 0), "status" varchar(20) NOT NULL, "start_date" date NULL, "end_date" date NULL, "security_code" varchar(50) NOT NULL UNIQUE, "emergency_contact" varchar(20) NOT NULL, "notes" text NOT NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "plan_id" bigint NOT NULL REFERENCES "security_securityplan" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "dashboard_savedproperty" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "property_id" integer unsigned NOT NULL CHECK ("property_id" >= 0), "created_at" datetime NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, CONSTRAINT "unique_saved_property_per_user" UNIQUE ("user_id", "property_id"));

CREATE TABLE "dashboard_securityorder" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "order_id" varchar(50) NOT NULL UNIQUE, "amount" decimal NOT NULL, "status" varchar(20) NOT NULL, "payment_status" varchar(20) NOT NULL, "payment_id" varchar(150) NOT NULL, "ordered_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "security_id" bigint NOT NULL REFERENCES "dashboard_propertysecurity" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "django_admin_log" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "object_id" text NULL, "object_repr" varchar(200) NOT NULL, "action_flag" smallint unsigned NOT NULL CHECK ("action_flag" >= 0), "change_message" text NOT NULL, "content_type_id" integer NULL REFERENCES "django_content_type" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "action_time" datetime NOT NULL);

CREATE TABLE "django_content_type" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "app_label" varchar(100) NOT NULL, "model" varchar(100) NOT NULL);

CREATE TABLE "django_migrations" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "app" varchar(255) NOT NULL, "name" varchar(255) NOT NULL, "applied" datetime NOT NULL);

CREATE TABLE "django_session" ("session_key" varchar(40) NOT NULL PRIMARY KEY, "session_data" text NOT NULL, "expire_date" datetime NOT NULL);

CREATE TABLE "emails_emaillog" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "event" varchar(80) NOT NULL, "recipient" varchar(254) NOT NULL, "subject" varchar(255) NOT NULL, "status" varchar(10) NOT NULL, "error" varchar(500) NOT NULL, "created_at" datetime NOT NULL);

CREATE TABLE "emails_outboundemail" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "event" varchar(80) NOT NULL, "recipient" varchar(254) NOT NULL, "subject" varchar(255) NOT NULL, "text_body" text NOT NULL, "html_body" text NOT NULL, "headers" text NOT NULL CHECK ((JSON_VALID("headers") OR "headers" IS NULL)), "status" varchar(10) NOT NULL, "attempts" smallint unsigned NOT NULL CHECK ("attempts" >= 0), "next_attempt_at" datetime NOT NULL, "last_error" varchar(255) NOT NULL, "created_at" datetime NOT NULL, "sent_at" datetime NULL);

CREATE TABLE "memberships_membershipcheckout" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "checkout_id" varchar(50) NOT NULL UNIQUE, "amount" decimal NOT NULL, "status" varchar(20) NOT NULL, "provider_order_id" varchar(128) NOT NULL, "payment_id" varchar(150) NOT NULL, "paid_at" datetime NULL, "reminder_stage" varchar(20) NOT NULL, "last_reminder_at" datetime NULL, "dismissed_at" datetime NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "plan_id" bigint NOT NULL REFERENCES "memberships_membershipplan" ("id") DEFERRABLE INITIALLY DEFERRED, "membership_id" bigint NULL REFERENCES "memberships_usermembership" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "memberships_membershipplan" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "name" varchar(100) NOT NULL, "description" text NOT NULL, "price" decimal NOT NULL, "duration_months" integer unsigned NOT NULL CHECK ("duration_months" >= 0), "covers_marketplace" bool NOT NULL, "marketplace_listing_allowance" integer unsigned NULL CHECK ("marketplace_listing_allowance" >= 0), "covers_verification" bool NOT NULL, "verification_benefit_note" varchar(255) NOT NULL, "covers_protection" bool NOT NULL, "protection_benefit_note" varchar(255) NOT NULL, "is_active" bool NOT NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL);

CREATE TABLE "memberships_usermembership" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "status" varchar(20) NOT NULL, "started_at" datetime NOT NULL, "expires_at" datetime NOT NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "plan_id" bigint NOT NULL REFERENCES "memberships_membershipplan" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "payments_paymentrefund" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "provider" varchar(32) NOT NULL, "provider_refund_id" varchar(128) NOT NULL, "amount" decimal NOT NULL, "currency" varchar(8) NOT NULL, "reason" varchar(255) NOT NULL, "status" varchar(12) NOT NULL, "error_reason" varchar(255) NOT NULL, "idempotency_key" varchar(128) NOT NULL UNIQUE, "raw_response" text NOT NULL CHECK ((JSON_VALID("raw_response") OR "raw_response" IS NULL)), "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "processed_at" datetime NULL, "requested_by_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "transaction_id" bigint NOT NULL REFERENCES "payments_paymenttransaction" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "payments_paymenttransaction" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "provider" varchar(32) NOT NULL, "mode" varchar(10) NOT NULL, "provider_order_id" varchar(128) NOT NULL, "provider_payment_id" varchar(128) NOT NULL, "amount" decimal NOT NULL, "currency" varchar(8) NOT NULL, "status" varchar(16) NOT NULL, "signature_digest" varchar(64) NOT NULL, "idempotency_key" varchar(128) NOT NULL UNIQUE, "error_reason" varchar(255) NOT NULL, "raw_response" text NOT NULL CHECK ((JSON_VALID("raw_response") OR "raw_response" IS NULL)), "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "captured_at" datetime NULL, "order_id" bigint NULL REFERENCES "security_securityorder" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "membership_checkout_id" bigint NULL REFERENCES "memberships_membershipcheckout" ("id") DEFERRABLE INITIALLY DEFERRED, CONSTRAINT "payment_txn_exactly_one_payable" CHECK ((("membership_checkout_id" IS NULL AND "order_id" IS NOT NULL) OR ("membership_checkout_id" IS NOT NULL AND "order_id" IS NULL))));

CREATE TABLE "payments_webhookevent" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "provider" varchar(32) NOT NULL, "event_id" varchar(190) NOT NULL, "event_type" varchar(120) NOT NULL, "payload_digest" varchar(64) NOT NULL, "received_at" datetime NOT NULL, "processed" bool NOT NULL, "notes" varchar(255) NOT NULL, CONSTRAINT "unique_provider_webhook_event" UNIQUE ("provider", "event_id"));

CREATE TABLE "properties_property" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "title" varchar(200) NOT NULL, "property_type" varchar(20) NOT NULL, "purpose" varchar(10) NOT NULL, "description" text NOT NULL, "price" decimal NOT NULL, "location" varchar(255) NOT NULL, "city" varchar(100) NOT NULL, "state" varchar(100) NOT NULL, "bedrooms" integer unsigned NOT NULL CHECK ("bedrooms" >= 0), "bathrooms" integer unsigned NOT NULL CHECK ("bathrooms" >= 0), "area" decimal NOT NULL, "image" varchar(100) NULL, "status" varchar(20) NOT NULL, "is_verified" bool NOT NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "owner_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "rejection_reason" varchar(500) NOT NULL, "verification_status" varchar(20) NOT NULL, "verified_at" datetime NULL, "aadhaar_last4" varchar(4) NOT NULL, "image_variants" text NOT NULL CHECK ((JSON_VALID("image_variants") OR "image_variants" IS NULL)), "locality" varchar(120) NOT NULL, "pincode" varchar(6) NOT NULL);

CREATE TABLE "properties_propertydocument" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "doc_type" varchar(30) NOT NULL, "file" varchar(100) NOT NULL, "original_name" varchar(255) NOT NULL, "status" varchar(20) NOT NULL, "reviewer_note" varchar(500) NOT NULL, "created_at" datetime NOT NULL, "reviewed_at" datetime NULL, "property_id" bigint NOT NULL REFERENCES "properties_property" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "security_securityassessment" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "property_id" integer unsigned NOT NULL CHECK ("property_id" >= 0), "status" varchar(20) NOT NULL, "eligibility" varchar(20) NOT NULL, "scheduled_date" date NULL, "notes" text NOT NULL, "completed_at" datetime NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "recommended_plan_id" bigint NULL REFERENCES "security_securityplan" ("id") DEFERRABLE INITIALLY DEFERRED, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE "security_securityorder" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "property_id" integer unsigned NOT NULL CHECK ("property_id" >= 0), "order_id" varchar(50) NOT NULL UNIQUE, "amount" decimal NOT NULL, "status" varchar(30) NOT NULL, "start_date" date NULL, "end_date" date NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL, "user_id" bigint NOT NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "plan_id" bigint NOT NULL REFERENCES "security_securityplan" ("id") DEFERRABLE INITIALLY DEFERRED, "payment_id" varchar(150) NOT NULL, "payment_status" varchar(20) NOT NULL, "paid_at" datetime NULL);

CREATE TABLE "security_securityplan" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "name" varchar(100) NOT NULL, "plan_type" varchar(20) NOT NULL UNIQUE, "description" text NOT NULL, "price" decimal NOT NULL, "duration_months" integer unsigned NOT NULL CHECK ("duration_months" >= 0), "monitoring" bool NOT NULL, "inspection" bool NOT NULL, "security_photos" bool NOT NULL, "emergency_support" bool NOT NULL, "instant_alerts" bool NOT NULL, "is_active" bool NOT NULL, "created_at" datetime NOT NULL, "updated_at" datetime NOT NULL);

CREATE TABLE "security_securityvisit" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "visit_date" date NOT NULL, "start_time" time NOT NULL, "end_time" time NOT NULL, "executive_name" varchar(150) NOT NULL, "executive_phone" varchar(20) NOT NULL, "status" varchar(20) NOT NULL, "notes" text NOT NULL, "created_at" datetime NOT NULL, "security_order_id" bigint NOT NULL REFERENCES "security_securityorder" ("id") DEFERRABLE INITIALLY DEFERRED, "completed_at" datetime NULL, "executive_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "report" text NOT NULL);

CREATE TABLE "security_securityvisitphoto" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "image" varchar(100) NOT NULL, "caption" varchar(200) NOT NULL, "created_at" datetime NOT NULL, "uploaded_by_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED, "visit_id" bigint NOT NULL REFERENCES "security_securityvisit" ("id") DEFERRABLE INITIALLY DEFERRED);

CREATE TABLE sqlite_sequence(name,seq);

CREATE TABLE "token_blacklist_blacklistedtoken" ("blacklisted_at" datetime NOT NULL, "token_id" bigint NOT NULL UNIQUE REFERENCES "token_blacklist_outstandingtoken" ("id") DEFERRABLE INITIALLY DEFERRED, "id" integer NOT NULL PRIMARY KEY AUTOINCREMENT);

CREATE TABLE "token_blacklist_outstandingtoken" ("id" integer NOT NULL PRIMARY KEY AUTOINCREMENT, "token" text NOT NULL, "created_at" datetime NULL, "expires_at" datetime NOT NULL, "jti" varchar(255) NOT NULL UNIQUE, "user_id" bigint NULL REFERENCES "accounts_user" ("id") DEFERRABLE INITIALLY DEFERRED);

