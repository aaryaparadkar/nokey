import { Route, Routes } from "react-router";
import { Layout } from "@/components/layout";
import { LandingPage } from "@/pages/landing";
import { LoginPage } from "@/pages/login";
import { MyPastesPage } from "@/pages/my-pastes";
import { NewPastePage } from "@/pages/new-paste";
import { NotFoundPage } from "@/pages/not-found";
import { PastePage } from "@/pages/paste";
import { Placeholder } from "@/pages/placeholder";
import { RegisterPage } from "@/pages/register";

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<LandingPage />} />
        <Route path="new" element={<NewPastePage />} />
        <Route path="p/:id" element={<PastePage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="account" element={<Placeholder title="Account" />} />
        <Route path="me" element={<MyPastesPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
