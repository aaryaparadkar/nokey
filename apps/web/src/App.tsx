import { Route, Routes } from "react-router";
import { Layout } from "@/components/layout";
import { AccountPage } from "@/pages/account";
import { InspectorPage } from "@/pages/inspector";
import { LandingPage } from "@/pages/landing";
import { LoginPage } from "@/pages/login";
import { MyPastesPage } from "@/pages/my-pastes";
import { NewPastePage } from "@/pages/new-paste";
import { NotFoundPage } from "@/pages/not-found";
import { PastePage } from "@/pages/paste";
import { RecoverPage } from "@/pages/recover";
import { RegisterPage } from "@/pages/register";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LandingPage />} />
        <Route path="new" element={<NewPastePage />} />
        <Route path="p/:id" element={<PastePage />} />
        <Route path="inspector" element={<InspectorPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="recover" element={<RecoverPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="me" element={<MyPastesPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
