import { RouterProvider } from "react-router-dom";
import "./App.css";
import router from "./routes/router.jsx";
import LotExpiryAlertModal from "./components/ui/LotExpiryAlertModal";
import ToastContainer from "./components/ui/ToastContainer";

function App() {
  return (
    <>
      <RouterProvider router={router} />
      <ToastContainer />
      <LotExpiryAlertModal onView={() => router.navigate("/lots-peremptions")} />
    </>
  );
}

export default App;
