import React from "react";
// 🟢 IMPORT YOUR CENTRAL CONFIG
import { APP_CONFIG } from "../../config";

export default function AboutUs() {
  const headerStyle = { color: "#f4f4f5", marginTop: "32px", marginBottom: "12px", fontSize: "20px", fontWeight: "700" };
  const subHeaderStyle = { color: "#f4f4f5", marginTop: "20px", marginBottom: "8px", fontSize: "16px", fontWeight: "600" };
  const textBlockStyle = { marginBottom: "16px", lineHeight: "1.75", color: "#d4d4d8" };

  // 🟢 Auto-format the brand name (e.g., "NAIJA" + "HOMEMADE" -> "Naijahomemade")
  const brandName = APP_CONFIG.appNamePrefix.charAt(0).toUpperCase() + 
                    APP_CONFIG.appNamePrefix.slice(1).toLowerCase() + 
                    APP_CONFIG.appNameSuffix.toLowerCase();

  return (
    <div style={{ lineHeight: "1.75", color: "#d4d4d8", fontSize: "15px" }}>
      <section>
        <p style={textBlockStyle}>
          Welcome to <strong>{brandName}</strong>, where passion meets privilege, and fandom reaches new heights! We're not just a platform; we're your exclusive gateway to an immersive world of entertainment and connection. Here, being a fan means more – it means having the key to unlock doors others can only dream of opening.
        </p>
        <p style={textBlockStyle}>
          Our {brandName} experience is designed for those who crave more than just the ordinary. It's a journey that begins with exploration, as you navigate through a curated universe of exclusive content and behind-the-scenes wonders. From unreleased tracks to intimate moments with your favorite creators, we ensure you're not just a spectator but an integral part of the magic.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>Who Are We?</h2>
        <p style={textBlockStyle}>
          Founded on the belief in the transformative power of creativity, <strong>{brandName}</strong> was born from a desire to address the unique challenges faced by African content creators in the digital landscape. We understand the ambition and passion driving these individuals and are committed to providing the tools, resources, and community they need to succeed.
        </p>
        <p style={textBlockStyle}>
          Our team comprises dedicated professionals with a deep understanding of the African creative landscape. We blend the personalities of the <strong>Jester, Lover, Creator, and Explorer</strong>—bringing fun, fostering community, innovating content creation, and constantly seeking opportunities to showcase African talent to the world.
        </p>
      </section>

      <section style={{ marginTop: "24px" }}>
        <h2 style={headerStyle}>Our Mission & Vision</h2>
        
        <h3 style={subHeaderStyle}>Our Mission</h3>
        <p style={textBlockStyle}>
          To empower the next generation of African creators by providing a global platform for monetization and fan engagement, enabling them to achieve financial freedom and artistic fulfillment.
        </p>

        <h3 style={subHeaderStyle}>Our Vision</h3>
        <p style={textBlockStyle}>
          A world where every African creator can effortlessly monetize their talent, build a sustainable career, and connect with a global audience.
        </p>
      </section>

      <section>
        <h2 style={headerStyle}>Our Values</h2>
        <ul style={{ paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "10px", margin: "14px 0", color: "#d4d4d8" }}>
          <li><strong style={{ color: "#f4f4f5" }}>Passion:</strong> You should be able to make a living doing what you love.</li>
          <li><strong style={{ color: "#f4f4f5" }}>Sustainability:</strong> We build platforms for lasting careers, rewarding hard work and dedication.</li>
          <li><strong style={{ color: "#f4f4f5" }}>Transparency:</strong> Trust is essential. We are open and honest with our creators and fans.</li>
          <li><strong style={{ color: "#f4f4f5" }}>Innovation:</strong> We are constantly pushing boundaries to create new ways to connect and earn.</li>
          <li><strong style={{ color: "#f4f4f5" }}>Creativity:</strong> We celebrate the power of imagination and reward creative expression.</li>
        </ul>
      </section>

      <section>
        <h2 style={headerStyle}>What Makes Us Different</h2>
        <p style={textBlockStyle}>
          Unlike other platforms, <strong>{brandName}</strong> is specifically focused on empowering African creators. We understand the unique cultural context, challenges, and opportunities in the African market.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: "14px", marginTop: "14px" }}>
          <div>
            <strong style={{ color: "#f4f4f5" }}>Tailored Monetization:</strong> 
            <span style={{ marginLeft: "5px" }}>Revenue options including subscriptions, tips, merchandise, and brand partnerships.</span>
          </div>
          <div>
            <strong style={{ color: "#f4f4f5" }}>Global Reach:</strong> 
            <span style={{ marginLeft: "5px" }}>Access to a diverse international audience with dedicated promotion of African talent.</span>
          </div>
          <div>
            <strong style={{ color: "#f4f4f5" }}>Supportive Community:</strong> 
            <span style={{ marginLeft: "5px" }}>A network providing resources and mentorship specifically tailored to African needs.</span>
          </div>
          <div>
            <strong style={{ color: "#f4f4f5" }}>Safety & Sensitivity:</strong> 
            <span style={{ marginLeft: "5px" }}>A safe, inclusive environment sensitive to diverse cultural contexts.</span>
          </div>
        </div>
      </section>

      <section>
        <h2 style={headerStyle}>Looking Ahead</h2>
        <p style={textBlockStyle}>
          We envision <strong>{brandName}</strong> becoming the leading platform for African creators, driving economic growth within the continent's digital economy and showcasing incredible talent to the world. We are continuously developing new features and expanding our resources to further empower our community.
        </p>
      </section>
    </div>
  );
}