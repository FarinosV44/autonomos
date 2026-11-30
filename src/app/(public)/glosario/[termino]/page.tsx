import { notFound } from "next/navigation";
import { GlossaryTermPage, glossaryTermMetadata } from "@/components/content/GlossaryPage";
import { GLOSSARY, getGlossaryEntry } from "@/content/glossary";

export const dynamicParams = false;

export const generateStaticParams = () => GLOSSARY.map((e) => ({ termino: e.slug }));

type Props = { params: Promise<{ termino: string }> };

export const generateMetadata = async ({ params }: Props) => {
  const entry = getGlossaryEntry((await params).termino);
  return entry ? glossaryTermMetadata(entry) : {};
};

const Page = async ({ params }: Props) => {
  const entry = getGlossaryEntry((await params).termino);
  if (!entry) notFound();
  return <GlossaryTermPage entry={entry} />;
};

export default Page;
