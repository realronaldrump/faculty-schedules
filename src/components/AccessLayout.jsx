import { supportUrl } from "../utils/access";

export default function AccessLayout({ title, description, children }) {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center bg-[#f3f6f3] px-4 py-7 sm:py-12">
      <div className="w-full max-w-[28rem]">
        <img
          src="/brand/hsd-brand-mark-horizontal-green.svg"
          alt="Baylor University, Human Sciences & Design"
          className="mx-auto mb-7 w-64 max-w-full"
        />
        <div className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-hidden">
          <div className="h-1.5 bg-baylor-green">
            <div className="h-full w-1/5 bg-baylor-gold" />
          </div>
          <div className="p-6 sm:p-8">
            <p className="mb-2 text-xs uppercase font-bold tracking-[0.16em] text-baylor-green">
              HSD Dashboard
            </p>
            <h1 className={description ? "text-3xl mb-2" : "text-3xl mb-5"}>{title}</h1>
            {description && (
              <p className="text-gray-600 leading-relaxed text-[15px] mb-5">{description}</p>
            )}
            {children}
          </div>
        </div>
        <p className="mt-6 text-center text-gray-600 text-sm">
          <a
            href={supportUrl}
            className="font-semibold underline underline-offset-4"
            target="_blank"
            rel="noreferrer"
          >
            Contact the HSD office
          </a>
        </p>
      </div>
    </main>
  );
}
