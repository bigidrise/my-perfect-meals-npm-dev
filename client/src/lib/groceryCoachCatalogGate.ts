import { approvedProductDiscoveryEnabled } from "@shared/productDiscoveryCapability";

// Catalog availability is shared with the backend. Metadata and other staged
// features retain their own independent boundaries.
export const groceryCoachCatalogEnabled = approvedProductDiscoveryEnabled();
