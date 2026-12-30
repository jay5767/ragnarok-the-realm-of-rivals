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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {filtered.map((country) => (
            <button
              key={country.code}
              type="button"
              onClick={() => void handleSelectCountry(country.name)}
              className="group rounded-xl border border-[var(--border)] hover:border-emerald-500/70 bg-[var(--surface)] p-4 text-left transition-all flex items-center gap-3 shadow-sm hover:shadow-md"
            >
              <span
                className="text-3xl leading-none shrink-0 font-emoji"
                aria-hidden="true"
              >
                {country.flag}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-bold text-[var(--text)] group-hover:text-emerald-400 truncate">
                  {country.name}
                </div>
                <div className="text-[11px] font-mono-tabular text-[var(--muted)] uppercase">
                  {country.code}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
