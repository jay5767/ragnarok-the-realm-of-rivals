import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Globe2, RefreshCw, Search } from "lucide-react";
import { useSocket } from "../context/SocketContext";

interface CountryCard {
  name: string;
  code: string;
  flag: string;
}

export function AtlasMapsPage() {
  const navigate = useNavigate();
  const { room, sendGameAction } = useSocket();
  const [countries, setCountries] = useState<CountryCard[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadCountries = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/maps/countries");
      if (!res.ok) throw new Error("Failed");
      const data = (await res.json()) as CountryCard[];
      if (!Array.isArray(data)) throw new Error("Invalid shape");
      setCountries(data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCountries();
  }, [loadCountries]);

  const query = search.trim().toLowerCase();
  const filtered = countries.filter((c) => c.name.toLowerCase().includes(query));

  const handleSelectCountry = async (countryName: string) => {
    if (room && room.selectedGameId === "atlas-drop" && room.status === "PLAYING") {
      await sendGameAction("configure_round", { countryFilter: countryName });
      navigate(`/r/${room.code}`);
      return;
    }
    navigate("/create?game=atlas-drop");
  };

  return (
    <div className="ctp-container py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="rounded-full bg-[#e03e3e] hover:bg-[#c83232] text-white px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 shadow transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-2xl font-black tracking-tight flex items-center gap-2">
              <Globe2 className="w-6 h-6 text-emerald-500" />
              <span>Maps</span>
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Explore countries available in World Atlas / Atlas Drop
            </p>
          </div>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search countries..."
            aria-label="Search countries"
            className="w-full rounded-full border border-[var(--border)] bg-[var(--surface)] pl-9 pr-4 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] animate-pulse"
            />
          ))}
        </div>
      ) : error ? (
        <div className="ctp-card py-12 text-center space-y-3">
          <p className="text-sm font-semibold text-rose-400">Could not load maps</p>
          <button
            type="button"
            onClick={() => void loadCountries()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 text-xs font-bold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ctp-card py-10 text-center text-sm text-[var(--muted)]">
          No countries matched &ldquo;{search}&rdquo;.
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {filtered.map((country, idx) => (
            <button
              key={country.code}
              type="button"
              onClick={() => void handleSelectCountry(country.name)}
              className="group relative h-32 sm:h-36 rounded-2xl overflow-hidden border border-[#245734]/70 hover:border-[#4ade80] bg-[#0a1b10] text-left transition-all shadow-lg hover:shadow-[0_12px_28px_rgba(34,139,59,0.28)] hover:-translate-y-0.5 cursor-pointer"
            >
              <img
                src={`https://flagcdn.com/h240/${country.code.toLowerCase()}.png`}
                alt=""
                loading={idx < 12 ? "eager" : "lazy"}
                decoding="async"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = "none";
                }}
                className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:opacity-75 group-hover:scale-105 transition-all duration-300"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(6,16,10,0.22) 0%, rgba(7,20,12,0.88) 72%, rgba(7,16,10,0.96) 100%)",
                }}
              />

              <div className="relative z-10 h-full p-3.5 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-2">
                  <img
                    src={`https://flagcdn.com/w80/${country.code.toLowerCase()}.png`}
                    alt={`${country.name} flag`}
                    loading={idx < 12 ? "eager" : "lazy"}
                    className="h-5 w-7 rounded object-cover border border-white/25 shadow-sm"
                  />
                  <span className="rounded-full bg-[#144119]/90 border border-[#4ade80]/40 px-2 py-0.5 text-[10px] font-mono-tabular font-extrabold uppercase text-[#4ade80]">
                    {country.code}
                  </span>
                </div>

                <div className="flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm sm:text-base font-black text-white group-hover:text-[#4ade80] truncate transition-colors">
                      {country.name}
                    </div>
                    <div className="text-[10px] font-semibold text-white/65">
                      Street View Map
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-white/10 group-hover:bg-[#228b3b] px-2.5 py-0.5 text-[10px] font-extrabold text-white transition-colors">
                    Play →
                  </span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
