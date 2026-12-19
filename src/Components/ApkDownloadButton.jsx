import { HiOutlineDownload } from "react-icons/hi";
import "../assets/CSS/ApkDownloadButton.css";

// Header button: one click downloads the Android app (.apk).
// The file lives in the project's  public/downloads/  folder, so it is served from
// <this website>/downloads/<file>.apk
export default function ApkDownloadButton({ fileName = "Achieve.apk", file = "achieve.apk" }) {
  const href = `${import.meta.env.BASE_URL || "/"}downloads/${file}`.replace("//downloads", "/downloads");

  return (
    <a
      className="apkDownloadButton"
      href={href}
      download={fileName}
      title="Download the Android app"
      aria-label="Download APK"
    >
      <HiOutlineDownload />
      <span>Download APK</span>
    </a>
  );
}
