# Business Suite Enrollment & Continuing Membership Guide (EN / ES)

---

## English

### 1. Paid Organization Enrollment ($44.99/month)
- New Organizations begin with the existing 30-day complimentary pilot (`onboarding_pilot`). No automatic conversion occurs when the pilot ends.
- When transitioning to a paid Organization subscription ($44.99/month, flat quantity `1`), the owner can choose their **Continuing Membership** preference during enrollment:
  - **Pro — $29.99/month (Recommended):** Full personal Pro access and the minimum personal tier for personal affiliate participation.
  - **Essential — $19.99/month:** Core personal Essential membership.
  - **Free — $0/month:** Standard free personal account with all personal data preserved.
- **When billing starts:** The chosen continuing membership begins **only after** Organization access expires and **only if** the owner has no other qualifying paid Organization, independent Studio, or personal subscription. **$0.00 is due today** for continuing membership.
- **Separate personal payment authorization:** Paid continuation (Pro or Essential) requires explicit consent and separate personal payment method authorization on the owner's personal Stripe customer (`users.stripe_customer_id`), strictly separated from the Organization Stripe customer (`businesses.stripe_customer_id`).

### 2. Organization Access Status & Cancellation ("Choose Your Continuing Membership")
- **More → Organization Access** separates **Access Status** (Active / Expired), **Renewal Status** (Renewal active / Renewal stopped · ends `<date>`), **Paid-Through Date**, and **Scheduled Continuing Membership**.
- Selecting **End Organization** opens the **Choose Your Continuing Membership** dialog displaying **Pro ($29.99/mo · Recommended)**, **Essential ($19.99/mo)**, and **Free ($0/mo)** alongside the effective date, recurring price, and **$0.00 due today**.
- Cancelling Organization renewal **never** requires buying a paid personal membership.
- **Changing or withdrawing before expiration:**
  - Owners who already authorized a personal payment method can switch between **Pro ($29.99/mo)** and **Essential ($19.99/mo)** without repeating Stripe Setup Checkout.
  - Owners can select **Switch to Free ($0/mo)** at any time before expiration to withdraw a scheduled paid continuation.
  - Clicking **Keep Organization** (reversing cancellation) automatically cancels any scheduled continuing membership transition (`cancelled_by_reversal`).
- **Historical revenue preservation:** After Organization expiration, the verified owner retains read-only access to historical Organization commissions and payouts.

### 3. Missed-Webhook Reconciliation & Safe Webhook Verification
- **Automatic reconciliation:** `startOrganizationTransitionReconciler()` runs every 10 minutes in both `server/index.ts` and `server/prod.ts` (strictly skipped when `developmentStripeIsolated()` is active). It verifies actual Stripe subscription status before executing any due transition, uses deterministic idempotency keys (`mpm-org-pro-transition:<transitionId>`), never creates trials, and never grants paid access if an invoice fails.
- **Safe method to verify real Stripe webhook delivery (without touching Production or live Stripe):**
  1. Keep the isolated Billing Sandbox running (`mpm_billing_sandbox_isolated` + `sk_test_...`).
  2. Either forward Stripe Test Mode events locally using the Stripe CLI (`stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook`) with the CLI's test signing secret (`whsec_...`), **or** configure a Replit **Development external access token** on the sandbox webhook URL so Stripe Test Mode can reach `https://<dev-domain>/api/stripe/webhook` past the private Replit dev proxy.
  3. Trigger `checkout.session.completed`, `customer.subscription.deleted`, and `invoice.paid` in Stripe Test Mode and confirm `stripe_billing_events` records `status = 'processed'` with verified signature checks.

---

## Español

### 1. Inscripción de Organización de Pago ($44.99/mes)
- Las organizaciones nuevas comienzan con el piloto gratuito existente de 30 días (`onboarding_pilot`). No existe conversión automática al finalizar el piloto.
- Al activar la suscripción de pago de la organización ($44.99/mes, tarifa fija cantidad `1`), el propietario puede elegir su **Membresía de Continuación** durante la inscripción:
  - **Pro — $29.99/mes (Recomendado):** Acceso personal Pro completo y nivel mínimo personal para participar como afiliado personal.
  - **Essential — $19.99/mes:** Membresía personal Essential.
  - **Gratis — $0/mes:** Cuenta personal gratuita conservando todos tus datos personales.
- **Inicio de cobro:** La membresía elegida comienza **solo después** de que venza el acceso de la organización y **solo si** no existe otra organización de pago, Studio independiente o suscripción personal vigente. **$0.00 hoy** por la membresía de continuación.
- **Autorización de pago personal separada:** Las opciones de pago (Pro o Essential) requieren consentimiento explícito y autorización separada en el cliente personal de Stripe (`users.stripe_customer_id`), estrictamente separado del cliente de la organización (`businesses.stripe_customer_id`).

### 2. Estado del Acceso y Cancelación ("Elige tu membresía de continuación")
- **Más → Acceso a la organización** separa claramente el **Estado del acceso**, el **Estado de renovación**, la **Fecha de vigencia del pago** y la **Membresía de continuación programada**.
- Al seleccionar **Finalizar suscripción de la organización**, se muestra el diálogo **Elige tu membresía de continuación** con **Pro ($29.99/mes · Recomendado)**, **Essential ($19.99/mes)** y **Gratis ($0/mes)**, mostrando la fecha de inicio, el precio recurrente y **$0.00 hoy**.
- Cancelar la organización **nunca** exige comprar un plan personal de pago.
- **Cambiar o retirar antes del vencimiento:**
  - Si ya autorizaste un método de pago personal, puedes cambiar entre **Pro ($29.99/mes)** y **Essential ($19.99/mes)** sin duplicar la configuración de pago en Stripe.
  - Puedes elegir **Cambiar a Gratis ($0/mes)** en cualquier momento antes del vencimiento para retirar la continuación de pago.
  - Al seleccionar **Conservar suscripción de la organización** (revertir la cancelación), cualquier transición programada se cancela automáticamente (`cancelled_by_reversal`).
- **Ingresos históricos:** Tras el vencimiento, el propietario verificado conserva acceso de solo lectura a comisiones y pagos históricos.

### 3. Reconciliación Automática de Webhooks y Verificación Segura
- `startOrganizationTransitionReconciler()` se ejecuta automáticamente cada 10 minutos en `server/index.ts` y `server/prod.ts` (desactivado en el aislamiento normal de desarrollo), verificando el estado real en Stripe con claves idempotentes y sin períodos de prueba adicionales.
- Para verificar la entrega directa de webhooks de Stripe en modo de prueba sin tocar Producción ni Stripe en vivo, utiliza `stripe listen --forward-to http://127.0.0.1:5000/api/stripe/webhook` o un token de acceso externo de desarrollo de Replit en el entorno aislado del Billing Sandbox.
