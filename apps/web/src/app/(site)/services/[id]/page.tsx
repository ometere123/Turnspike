import { Directory } from "@/components/site/directory";
export default async function ServicePage({params}:{params:Promise<{id:string}>}){return <Directory id={(await params).id}/>;}
