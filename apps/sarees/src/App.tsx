import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.js";
import { CartProvider } from "./cart/CartContext.js";
import { AppChrome } from "./shell/AppChrome.js";
import { ExplorePage } from "./pages/ExplorePage.js";
import { HomePage } from "./pages/HomePage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage.js";
import { ChangePasswordPage } from "./pages/ChangePasswordPage.js";
import { ShopperSignupPage } from "./pages/ShopperSignupPage.js";
import { VendorSignupPage } from "./pages/VendorSignupPage.js";
import { CartPage } from "./pages/CartPage.js";
import { CheckoutPage } from "./pages/CheckoutPage.js";
import { CheckoutPaymentPage } from "./pages/CheckoutPaymentPage.js";
import { OrderConfirmationPage } from "./pages/OrderConfirmationPage.js";
import { OrdersPage } from "./pages/OrdersPage.js";
import { OrderTrackingPage } from "./pages/OrderTrackingPage.js";
import { VendorOrdersPage } from "./pages/VendorOrdersPage.js";
import { AdminOrdersPage } from "./pages/AdminOrdersPage.js";
import { FavouritesPage } from "./pages/FavouritesPage.js";
import { StoreInfoPage } from "./pages/StoreInfoPage.js";
import { ProfilePage } from "./pages/ProfilePage.js";
import { VendorProductsPage } from "./pages/VendorProductsPage.js";
import { CategoryBrowsePage } from "./pages/CategoryBrowsePage.js";
import { ProductDetailPage } from "./pages/ProductDetailPage.js";
import { VendorProductEditPage } from "./pages/VendorProductEditPage.js";
import { VendorProductStorefrontPage } from "./pages/VendorProductStorefrontPage.js";
import { LookupAdminPage } from "./pages/LookupAdminPage.js";
import { StorefrontSponsoredAdsAdminPage } from "./pages/StorefrontSponsoredAdsAdminPage.js";
import { AdminPortalUsersPage } from "./pages/AdminPortalUsersPage.js";
import { AdminWhatsAppIngestionPage } from "./pages/AdminWhatsAppIngestionPage.js";
import { AdminRecommendationsPage } from "./pages/AdminRecommendationsPage.js";
import { VisitorPreferencesPage } from "./pages/VisitorPreferencesPage.js";
import { BoutiquePage } from "./pages/BoutiquePage.js";
import { SearchPage } from "./pages/SearchPage.js";
import { DevApiPing } from "./dev/DevApiPing.js";

import "./index.css";
import "./app-shell.css";

export function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <BrowserRouter>
          <DevApiPing />
          <Routes>
            <Route element={<AppChrome />}>
              <Route path="/" element={<HomePage />} />
              <Route path="/explore" element={<ExplorePage />} />
              <Route path="/boutique" element={<BoutiquePage />} />
              <Route path="/boutique/:vendorKey" element={<BoutiquePage />} />
              <Route path="/browse/:categorySlug" element={<CategoryBrowsePage />} />
              <Route path="/p/:productSlug" element={<ProductDetailPage />} />
              <Route path="/productDetail/:productKey" element={<ProductDetailPage />} />
              <Route path="/cart" element={<CartPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/checkout/payment" element={<CheckoutPaymentPage />} />
              <Route path="/checkout/confirmation/:orderId" element={<OrderConfirmationPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/account/change-password" element={<ChangePasswordPage />} />
              <Route path="/signup/vendor" element={<VendorSignupPage />} />
              <Route path="/signup/shopper" element={<ShopperSignupPage />} />
              <Route path="/settings" element={<StoreInfoPage />} />
              <Route path="/settings/notifications" element={<StoreInfoPage />} />
              <Route path="/account/profile" element={<ProfilePage />} />
              <Route path="/account/preferences" element={<VisitorPreferencesPage />} />
              <Route path="/vendor/products" element={<VendorProductsPage />} />
              <Route path="/vendor/products/:productId/storefront" element={<VendorProductStorefrontPage />} />
              <Route path="/vendor/products/:productId" element={<VendorProductEditPage />} />
              <Route path="/admin/lookups" element={<LookupAdminPage />} />
              <Route path="/admin/storefront-ads" element={<StorefrontSponsoredAdsAdminPage />} />
              <Route path="/admin/vendors" element={<AdminPortalUsersPage directory="vendors" />} />
              <Route path="/admin/shoppers" element={<AdminPortalUsersPage directory="shoppers" />} />
              <Route path="/admin/orders" element={<AdminOrdersPage />} />
              <Route path="/admin/whatsapp-ingestion" element={<AdminWhatsAppIngestionPage />} />
              <Route path="/admin/recommendations" element={<AdminRecommendationsPage />} />
              <Route path="/favourites" element={<FavouritesPage />} />
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/orders/track" element={<OrderTrackingPage />} />
              <Route path="/orders/track/:orderId" element={<OrderTrackingPage />} />
              <Route path="/vendor/orders" element={<VendorOrdersPage />} />
              <Route path="/communication" element={<StoreInfoPage />} />
              <Route path="/support" element={<StoreInfoPage />} />
              <Route path="/legal/privacy" element={<StoreInfoPage />} />
              <Route path="/legal/terms" element={<StoreInfoPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
      </CartProvider>
    </AuthProvider>
  );
}
